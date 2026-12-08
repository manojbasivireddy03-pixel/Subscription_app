import { Socket } from 'node:net';
import { API_PREFIX, DEFAULT_ROLE_PERMISSIONS, RealtimeEvent, routes } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InProcessEventBus } from '../src/core/bus';
import { users } from '../src/db/schema';
import { bearer, createTestApp, type TestApp } from './helpers/app';
import { accept, approve, completeGpsWorkflow, raise, submit } from './helpers/flows';
import { addDevice, addTechnician, createWorld, type Person, type World } from './helpers/world';

/** Parse SSE text the way the contract's client does: frames split by a blank line. */
function parseFrames(text: string): Array<{ event: string; data: RealtimeEvent }> {
  return text
    .split('\n\n')
    .filter((frame) => frame.trim() !== '')
    .map((frame) => {
      const lines = frame.split('\n');
      const event =
        lines
          .find((l) => l.startsWith('event:'))
          ?.slice(6)
          .trim() ?? '';
      const data = lines
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      return { event, data: RealtimeEvent.parse(JSON.parse(data)) };
    });
}

describe('realtime', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp({ deps: { heartbeatMs: 40 } });
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  /** Record what each listed person receives from the bus while `action` runs. */
  async function listen(people: Person[], action: () => Promise<unknown>) {
    const inbox = new Map(people.map((p) => [p.id, [] as RealtimeEvent[]]));
    const stops = people.map((p) =>
      t.ctx.bus.subscribe({ userId: p.id, role: p.row.role }, (event) =>
        inbox.get(p.id)?.push(event),
      ),
    );
    await action();
    for (const stop of stops) stop();
    return (p: Person) => inbox.get(p.id) ?? [];
  }
  const types = (events: RealtimeEvent[]) => events.map((e) => e.type);

  /** Open the SSE stream as `person` and collect the frames it receives. */
  async function openStream(person: Person | null, token: string | null = person?.token ?? null) {
    const response = await t.app.inject({
      method: 'GET',
      url: `${API_PREFIX}/events`,
      headers: { ...bearer(token), accept: 'text/event-stream' },
      payloadAsStream: true,
    });
    const stream = response.stream();
    let text = '';
    let ended = false;
    stream.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
    });
    stream.on('end', () => {
      ended = true;
    });
    return {
      response,
      /** True once the server has closed its side. */
      ended: () => ended,
      frames: () => parseFrames(text),
      async waitFor(predicate: (frames: ReturnType<typeof parseFrames>) => boolean) {
        const deadline = Date.now() + 5000;
        while (!predicate(parseFrames(text))) {
          if (Date.now() > deadline) throw new Error(`stream timed out; got: ${text}`);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        return parseFrames(text);
      },
      /** What the server sees when the client goes away: its side of the connection closes. */
      disconnect: () => response.raw.res.destroy(),
    };
  }

  describe('delivery rules', () => {
    it('sends offer.created only to the technicians who were offered the job', async () => {
      const everyone = [w.techA, w.techB, w.techOffline, w.techBlr, w.sales, w.admin];
      let ticketId = 0;
      const inbox = await listen(everyone, async () => {
        ticketId = (await raise(t, w, { city: 'Chennai' })).id;
      });

      for (const tech of [w.techA, w.techB]) {
        expect(types(inbox(tech))).toEqual(['offer.created']);
        const [event] = inbox(tech);
        expect(RealtimeEvent.parse(event)).toMatchObject({
          type: 'offer.created',
          offer: { ticketId, status: 'PENDING', city: 'Chennai' },
        });
      }
      expect(inbox(w.techOffline)).toEqual([]);
      expect(inbox(w.techBlr)).toEqual([]);
      // Staff hear that a ticket exists, never the offer itself.
      for (const staff of [w.sales, w.admin]) {
        expect(inbox(staff)).toEqual([{ type: 'ticket.updated', ticketId, status: 'OPEN' }]);
      }
    });

    it('sends ticket.updated to the assignee and staff, review.changed to admins', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raise(t, w);
      const everyone = [w.techA, w.techB, w.sales, w.admin];

      const onAccept = await listen(everyone, () => accept(t, w.techA, ticket.id));
      const assigned = { type: 'ticket.updated', ticketId: ticket.id, status: 'ASSIGNED' };
      expect(onAccept(w.techA)).toEqual([assigned]);
      expect(onAccept(w.sales)).toEqual([assigned]);
      expect(onAccept(w.admin)).toEqual([assigned]);
      expect(types(onAccept(w.techB))).toEqual(['offer.closed']);

      const working = await t.ok(routes.tickets.get, w.techA.token, { params: { id: ticket.id } });
      await completeGpsWorkflow(t, w.techA, working, tracker.identifier);

      const onSubmit = await listen(everyone, () => submit(t, w.techA, ticket.id));
      expect(types(onSubmit(w.techA))).toEqual(['ticket.updated']);
      expect(types(onSubmit(w.sales))).toEqual(['ticket.updated']);
      // Admins are also alerted that a job is waiting for their review.
      expect(types(onSubmit(w.admin))).toEqual([
        'notification.created',
        'ticket.updated',
        'review.changed',
      ]);
      expect(onSubmit(w.techB)).toEqual([]);

      const onApprove = await listen(everyone, () => approve(t, w, ticket.id));
      // The technician's stock changed too: the device left their inventory.
      expect(types(onApprove(w.techA)).sort()).toEqual([
        'inventory.changed',
        'notification.created',
        'ticket.updated',
      ]);
      expect(types(onApprove(w.admin))).toEqual(['ticket.updated', 'review.changed']);
      expect(types(onApprove(w.sales))).toEqual(['ticket.updated']);
      expect(onApprove(w.techB)).toEqual([]);
    });

    it('holds events back when the request fails', async () => {
      const ticket = await raise(t, w);
      const inbox = await listen([w.techA, w.sales], async () => {
        await t.fail(routes.tickets.assign, w.admin.token, {
          params: { id: ticket.id },
          body: { technicianId: w.sales.id },
        });
      });
      expect(inbox(w.techA)).toEqual([]);
      expect(inbox(w.sales)).toEqual([]);
    });
  });

  describe('GET /events', () => {
    it('refuses a stream without a valid token', async () => {
      const response = await t.app.inject({ method: 'GET', url: `${API_PREFIX}/events` });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    });

    it('streams SSE frames to the right technician, pings, and cleans up on disconnect', async () => {
      const bus = t.ctx.bus as InProcessEventBus;
      const before = bus.subscriberCount;
      const streamA = await openStream(w.techA);
      const streamBlr = await openStream(w.techBlr);

      expect(streamA.response.statusCode).toBe(200);
      expect(streamA.response.headers['content-type']).toContain('text/event-stream');
      expect(streamA.response.headers['cache-control']).toContain('no-cache');
      // The stream is written by hand, and still carries the headers every response does.
      expect(streamA.response.headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
      });
      expect(bus.subscriberCount).toBe(before + 2);

      const ticket = await raise(t, w, { city: 'Chennai' });
      const frames = await streamA.waitFor((all) => all.some((f) => f.event === 'offer.created'));
      const offerFrame = frames.find((f) => f.event === 'offer.created');
      expect(offerFrame?.data).toMatchObject({
        type: 'offer.created',
        offer: { ticketId: ticket.id, vehicleNumber: ticket.vehicleNumber },
      });
      // The first frame is a ping, and heartbeats keep coming.
      expect(frames[0]).toEqual({ event: 'ping', data: { type: 'ping' } });
      await streamA.waitFor((all) => all.filter((f) => f.event === 'ping').length >= 3);

      // The Bengaluru technician's stream saw pings only.
      const other = await streamBlr.waitFor((all) => all.length >= 2);
      expect(other.every((f) => f.event === 'ping')).toBe(true);

      streamA.disconnect();
      await expect.poll(() => bus.subscriberCount).toBe(before + 1);
      streamBlr.disconnect();
      await expect.poll(() => bus.subscriberCount).toBe(before);
    });

    it('holds one user to five open streams: a sixth closes the oldest', async () => {
      const bus = t.ctx.bus as InProcessEventBus;
      const before = bus.subscriberCount;
      const person = await addTechnician(t, { name: 'Many Tabs' });
      const other = await openStream(w.techB);
      const streams: Array<Awaited<ReturnType<typeof openStream>>> = [];
      for (let opened = 0; opened < 5; opened += 1) streams.push(await openStream(person));
      expect(bus.subscriberCount).toBe(before + 6);
      expect(streams.some((stream) => stream.ended())).toBe(false);

      const sixth = await openStream(person);
      expect(sixth.response.statusCode).toBe(200);
      await expect.poll(() => streams[0]?.ended()).toBe(true);
      const seventh = await openStream(person);
      await expect.poll(() => streams[1]?.ended()).toBe(true);
      // Five of theirs stay open and still get events; nobody else's stream was touched.
      expect(bus.subscriberCount).toBe(before + 6);
      expect([...streams.slice(2), sixth, seventh].some((stream) => stream.ended())).toBe(false);
      expect(other.ended()).toBe(false);
      t.ctx.bus.publish({ userIds: [person.id] }, { type: 'inventory.changed' });
      await seventh.waitFor((all) => all.some((f) => f.event === 'inventory.changed'));
      expect(streams[0]?.frames().some((f) => f.event === 'inventory.changed')).toBe(false);

      for (const stream of [...streams, sixth, seventh, other]) stream.disconnect();
      await expect.poll(() => bus.subscriberCount).toBe(before);
    });

    it('closes the stream at the next heartbeat once the user is deactivated', async () => {
      const bus = t.ctx.bus as InProcessEventBus;
      const before = bus.subscriberCount;
      const leaver = await addTechnician(t, { name: 'Leaving Today' });
      const stream = await openStream(leaver);
      await stream.waitFor((all) => all.length >= 3);
      expect(stream.ended()).toBe(false);

      await t.ctx.db.update(users).set({ active: false }).where(eq(users.id, leaver.id));
      await expect.poll(() => stream.ended()).toBe(true);
      await expect.poll(() => bus.subscriberCount).toBe(before);
      // Nothing published after that reaches them, and they cannot reconnect.
      const framesAtClose = stream.frames().length;
      t.ctx.bus.publish({ userIds: [leaver.id] }, { type: 'inventory.changed' });
      expect(stream.frames()).toHaveLength(framesAtClose);
      expect((await openStream(leaver)).response.statusCode).toBe(401);
    });

    it('closes a live stream when its role permissions change', async () => {
      const bus = t.ctx.bus as InProcessEventBus;
      const before = bus.subscriberCount;
      const stream = await openStream(w.techA);
      await stream.waitFor((frames) => frames.length >= 2);

      try {
        await t.ok(routes.staff.updatePermissions, w.admin.token, {
          params: { role: 'TECHNICIAN' },
          body: {
            permissions: DEFAULT_ROLE_PERMISSIONS.TECHNICIAN.filter(
              (scope) => scope !== 'field.jobs',
            ),
          },
        });
        await expect.poll(() => stream.ended()).toBe(true);
        expect((await t.fail(routes.me.offers, w.techA.token)).code).toBe('FORBIDDEN');
      } finally {
        stream.disconnect();
        await t.ok(routes.staff.updatePermissions, w.admin.token, {
          params: { role: 'TECHNICIAN' },
          body: { permissions: [...DEFAULT_ROLE_PERMISSIONS.TECHNICIAN] },
        });
      }

      await expect.poll(() => bus.subscriberCount).toBe(before);
    });

    it('closes the stream when its token runs out, not only at the next connect', async () => {
      const bus = t.ctx.bus as InProcessEventBus;
      const before = bus.subscriberCount;
      const shortLived = t.app.jwt.sign(
        { sub: w.techA.id, role: 'TECHNICIAN' },
        { expiresIn: '2s' },
      );
      const stream = await openStream(w.techA, shortLived);
      expect(stream.response.statusCode).toBe(200);
      await stream.waitFor((all) => all.length >= 2);
      expect(stream.ended()).toBe(false);

      await expect.poll(() => stream.ended(), { timeout: 5000 }).toBe(true);
      await expect.poll(() => bus.subscriberCount).toBe(before);
    });

    it('drops a client that stops reading once about a megabyte is waiting for it', async () => {
      const slow = await createTestApp({ deps: { heartbeatMs: 60_000 } });
      const socket = new Socket();
      try {
        const person = (await createWorld(slow)).techA;
        const bus = slow.ctx.bus as InProcessEventBus;
        const address = await slow.app.listen({ port: 0, host: '127.0.0.1' });
        const { port } = new URL(address);

        // A raw connection that asks for the stream, sees it open, and never reads again.
        await new Promise<void>((resolve) => socket.connect(Number(port), '127.0.0.1', resolve));
        socket.write(
          `GET ${API_PREFIX}/events HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${person.token}\r\n\r\n`,
        );
        await new Promise<void>((resolve) => socket.once('data', () => resolve()));
        socket.pause();
        expect(bus.subscriberCount).toBe(1);

        // 64 KiB frames. The kernel's socket buffers soak up the first few megabytes; after
        // that every frame queues in this process, which is what must not grow without end.
        const frame: RealtimeEvent = {
          type: 'offer.closed',
          offerId: 'x'.repeat(64 * 1024),
          ticketId: 1,
          reason: 'EXPIRED',
        };
        const LIMIT_MB = 48;
        let publishedMb = 0;
        while (bus.subscriberCount > 0 && publishedMb < LIMIT_MB) {
          for (let burst = 0; burst < 16; burst += 1) bus.publish({ userIds: [person.id] }, frame);
          publishedMb += 1;
          await new Promise((resolve) => setImmediate(resolve));
        }

        expect(bus.subscriberCount, `still subscribed after ${publishedMb} MB`).toBe(0);
        expect(publishedMb).toBeLessThan(LIMIT_MB);

        // A reader that keeps up is not affected by the limit, however much it is sent.
        const reader = await slow.app.inject({
          method: 'GET',
          url: `${API_PREFIX}/events`,
          headers: bearer(person.token),
          payloadAsStream: true,
        });
        let received = 0;
        reader.stream().on('data', (chunk: Buffer) => {
          received += chunk.length;
        });
        for (let sent = 0; sent < 64; sent += 1) {
          bus.publish({ userIds: [person.id] }, frame);
          await new Promise((resolve) => setImmediate(resolve));
        }
        await expect.poll(() => received).toBeGreaterThan(4 * 1024 * 1024);
        expect(bus.subscriberCount).toBe(1);
        reader.raw.res.destroy();
      } finally {
        socket.destroy();
        await slow.close();
      }
    });

    it('ends open streams when the app shuts down', async () => {
      const other = await createTestApp();
      const person = (await createWorld(other)).techA;
      const response = await other.app.inject({
        method: 'GET',
        url: `${API_PREFIX}/events`,
        headers: bearer(person.token),
        payloadAsStream: true,
      });
      const ended = new Promise<void>((resolve) => response.stream().on('end', resolve).resume());
      await other.close();
      await ended;
      expect((other.ctx.bus as InProcessEventBus).subscriberCount).toBe(0);
    });
  });
});
