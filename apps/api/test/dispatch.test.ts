import { type RealtimeEvent, routes } from '@fsm/contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sweepExpiredOffers } from '../src/modules/dispatch/service';
import { createTestApp, type TestApp } from './helpers/app';
import { accept, raise } from './helpers/flows';
import { addTechnician, createWorld, type Person, type World } from './helpers/world';

describe('dispatch', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const offersOf = async (tech: Person) => (await t.ok(routes.me.offers, tech.token)).items;
  const recipientsOf = async (ticketId: number) =>
    (await t.ok(routes.tickets.offers, w.sales.token, { params: { id: ticketId } })).items;

  /** Everything `person` would receive over SSE while `action` runs. */
  async function eventsFor(
    person: Person,
    action: () => Promise<unknown>,
  ): Promise<RealtimeEvent[]> {
    const received: RealtimeEvent[] = [];
    const stop = t.ctx.bus.subscribe({ userId: person.id, role: person.row.role }, (event) =>
      received.push(event),
    );
    await action();
    stop();
    return received;
  }

  describe('broadcast', () => {
    it('offers a new ticket only to online technicians in the same city', async () => {
      const ticket = await raise(t, w, { city: 'Chennai' });

      expect(ticket.status).toBe('OPEN');
      expect(ticket.id).toBeGreaterThanOrEqual(1_000_001);
      expect((await offersOf(w.techA)).map((o) => o.ticketId)).toEqual([ticket.id]);
      expect((await offersOf(w.techB)).map((o) => o.ticketId)).toEqual([ticket.id]);
      expect(await offersOf(w.techOffline)).toEqual([]);
      expect(await offersOf(w.techBlr)).toEqual([]);

      const recipients = await recipientsOf(ticket.id);
      expect(recipients.map((r) => r.technicianName).sort()).toEqual(['Tech A', 'Tech B']);
      expect(recipients.every((r) => r.status === 'PENDING' && r.respondedAt === null)).toBe(true);
    });

    it('matches the city without regard to case', async () => {
      const ticket = await raise(t, w, { city: 'bengaluru', state: 'Karnataka' });
      expect((await offersOf(w.techBlr)).map((o) => o.ticketId)).toEqual([ticket.id]);
      expect(await offersOf(w.techA)).toEqual([]);
    });

    it('writes CREATED then BROADCAST to the timeline', async () => {
      const ticket = await raise(t, w);
      expect(ticket.events.map((e) => e.type)).toEqual(['CREATED', 'BROADCAST']);
      expect(ticket.events[1]?.message).toBe('Offered to 2 technicians');
      expect(ticket.events[0]?.actorName).toBe('Sales Person');
    });

    it('withholds the fleet owner from an offer and expires it after the configured TTL', async () => {
      const ticket = await raise(t, w, { relayInstallation: true, serviceChargeApplicable: true });
      const [offer] = await offersOf(w.techA);

      expect(offer).toMatchObject({
        ticketId: ticket.id,
        status: 'PENDING',
        type: 'INSTALLATION',
        plan: 'AIS',
        relayInstallation: true,
        serviceChargeApplicable: true,
        vehicleNumber: ticket.vehicleNumber,
        city: 'Chennai',
      });
      const leaked = Object.keys(offer ?? {}).filter((k) => /fo|street|address/i.test(k));
      expect(leaked).toEqual([]);
      const ttlMs = new Date(offer!.expiresAt).getTime() - new Date(offer!.createdAt).getTime();
      expect(ttlMs).toBe(30 * 60_000);
    });

    it('defaults the due date to the end of the appointment window', async () => {
      const ticket = await raise(t, w, {
        appointmentFrom: '2026-07-01',
        appointmentTo: '2026-07-03',
      });
      expect(ticket.dueDate).toBe('2026-07-03');
      expect((await raise(t, w, { dueDate: '2026-07-09' })).dueDate).toBe('2026-07-09');
    });
  });

  describe('accept', () => {
    it('lets exactly one of two concurrent accepts win', async () => {
      const ticket = await raise(t, w);
      const [offerA] = await offersOf(w.techA);
      const [offerB] = await offersOf(w.techB);

      const results = await Promise.all([
        t.send(routes.offers.accept, w.techA.token, { params: { id: offerA!.id } }),
        t.send(routes.offers.accept, w.techB.token, { params: { id: offerB!.id } }),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const loser = results.find((r) => r.status === 409)?.body as { error: { code: string } };
      expect(loser.error.code).toBe('OFFER_UNAVAILABLE');

      const after = await t.ok(routes.tickets.get, w.sales.token, { params: { id: ticket.id } });
      expect(after.status).toBe('ASSIGNED');
      expect([w.techA.id, w.techB.id]).toContain(after.assigneeId);
      expect(after.events.filter((e) => e.type === 'ACCEPTED')).toHaveLength(1);
      expect((await recipientsOf(ticket.id)).map((r) => r.status).sort()).toEqual([
        'ACCEPTED',
        'EXPIRED',
      ]);
    });

    it('holds up under a burst of accepts from many technicians', async () => {
      const crowd = await Promise.all(
        Array.from({ length: 6 }, (_, i) => addTechnician(t, { name: `Crowd ${i}` })),
      );
      const ticket = await raise(t, w);
      const everyone = [w.techA, w.techB, ...crowd];
      const offers = await Promise.all(everyone.map(offersOf));

      const statuses = await Promise.all(
        everyone.map(async (tech, i) => {
          const result = await t.send(routes.offers.accept, tech.token, {
            params: { id: offers[i]![0]!.id },
          });
          return result.status;
        }),
      );

      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(everyone.length - 1);
      const after = await t.ok(routes.tickets.get, w.sales.token, { params: { id: ticket.id } });
      expect(after.events.filter((e) => e.type === 'ACCEPTED')).toHaveLength(1);
    });

    it('gives the winner the full ticket and closes the offer for everyone else', async () => {
      const ticket = await raise(t, w, { foPhone: '9876501234' });

      const loserEvents = await eventsFor(w.techB, async () => {
        const mine = await accept(t, w.techA, ticket.id);
        expect(mine).toMatchObject({
          status: 'ASSIGNED',
          assigneeId: w.techA.id,
          assigneeName: 'Tech A',
          foPhone: '9876501234',
          foName: 'Test Fleet Owner',
          streetAddress: '1 Test Street',
        });
        expect(mine.assignedAt).toBe(t.clock.now().toISOString());
      });

      expect(loserEvents).toEqual([
        {
          type: 'offer.closed',
          offerId: expect.any(String),
          ticketId: ticket.id,
          reason: 'ACCEPTED_BY_OTHER',
        },
      ]);
      expect(await offersOf(w.techB)).toEqual([]);
      expect(await offersOf(w.techA)).toEqual([]);

      // A double tap by the winner simply returns their ticket again.
      const winning = (await recipientsOf(ticket.id)).find((r) => r.technicianId === w.techA.id);
      const again = await t.ok(routes.offers.accept, w.techA.token, {
        params: { id: winning!.offerId },
      });
      expect(again).toMatchObject({ id: ticket.id, status: 'ASSIGNED', assigneeId: w.techA.id });
      expect(again.events.filter((e) => e.type === 'ACCEPTED')).toHaveLength(1);

      const late = (await recipientsOf(ticket.id)).find((r) => r.technicianId === w.techB.id);
      const failure = await t.fail(routes.offers.accept, w.techB.token, {
        params: { id: late!.offerId },
      });
      expect(failure).toMatchObject({ status: 409, code: 'OFFER_UNAVAILABLE' });
      expect(failure.message).toMatch(/taken by another technician/);
    });

    it("cannot accept somebody else's offer or one that does not exist", async () => {
      await raise(t, w);
      const [offerA] = await offersOf(w.techA);
      expect(
        await t.fail(routes.offers.accept, w.techB.token, { params: { id: offerA!.id } }),
      ).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect(
        (await t.fail(routes.offers.accept, w.techA.token, { params: { id: 'not-a-uuid' } })).code,
      ).toBe('NOT_FOUND');
    });
  });

  describe('decline', () => {
    it('removes the offer for that technician and leaves the ticket on offer', async () => {
      const ticket = await raise(t, w);
      const [offerA] = await offersOf(w.techA);

      await t.ok(routes.offers.decline, w.techA.token, { params: { id: offerA!.id } });
      await t.ok(routes.offers.decline, w.techA.token, { params: { id: offerA!.id } });

      expect(await offersOf(w.techA)).toEqual([]);
      expect(await offersOf(w.techB)).toHaveLength(1);
      const declined = (await recipientsOf(ticket.id)).find((r) => r.technicianId === w.techA.id);
      expect(declined).toMatchObject({ status: 'DECLINED' });
      expect(declined?.respondedAt).not.toBeNull();

      const failure = await t.fail(routes.offers.accept, w.techA.token, {
        params: { id: offerA!.id },
      });
      expect(failure.code).toBe('OFFER_UNAVAILABLE');
      expect((await accept(t, w.techB, ticket.id)).assigneeId).toBe(w.techB.id);
    });

    it('tells staff, so the dispatch view shows the answer without a reload', async () => {
      const ticket = await raise(t, w);
      const [offerA] = await offersOf(w.techA);
      const decline = () =>
        t.ok(routes.offers.decline, w.techA.token, { params: { id: offerA!.id } });

      expect(await eventsFor(w.sales, decline)).toEqual([
        { type: 'ticket.updated', ticketId: ticket.id, status: 'OPEN' },
      ]);
      // Declining again changes nothing, so there is nothing to announce.
      expect(await eventsFor(w.sales, decline)).toEqual([]);
    });
  });

  describe('expiry', () => {
    it('hides an offer the moment it expires and the sweep closes it', async () => {
      const ticket = await raise(t, w);
      const [offerA] = await offersOf(w.techA);

      t.clock.advanceMinutes(29);
      expect(await sweepExpiredOffers(t.ctx)).toBe(0);
      expect(await offersOf(w.techA)).toHaveLength(1);

      t.clock.advanceMinutes(2);
      expect(await offersOf(w.techA)).toEqual([]);
      const unswept = await t.fail(routes.offers.accept, w.techA.token, {
        params: { id: offerA!.id },
      });
      expect(unswept.code).toBe('OFFER_UNAVAILABLE');
      expect((await recipientsOf(ticket.id)).every((r) => r.status === 'EXPIRED')).toBe(true);

      const events = await eventsFor(w.techA, async () => {
        expect(await sweepExpiredOffers(t.ctx)).toBe(2);
      });
      expect(events).toEqual([
        { type: 'offer.closed', offerId: offerA!.id, ticketId: ticket.id, reason: 'EXPIRED' },
      ]);
      expect(await sweepExpiredOffers(t.ctx)).toBe(0);

      const after = await t.ok(routes.tickets.get, w.sales.token, { params: { id: ticket.id } });
      expect(after.status).toBe('OPEN');
    });
  });

  describe('going online', () => {
    it('offers a technician the unclaimed tickets in their city they have no offer for', async () => {
      const chennai = await raise(t, w);
      await raise(t, w, { city: 'Bengaluru', state: 'Karnataka' });
      const taken = await raise(t, w);
      await accept(t, w.techA, taken.id);

      const events = await eventsFor(w.techOffline, async () => {
        const me = await t.ok(routes.me.setAvailability, w.techOffline.token, {
          body: { isOnline: true },
        });
        expect(me.isOnline).toBe(true);
      });

      expect(events.map((e) => e.type)).toEqual(['offer.created']);
      expect((await offersOf(w.techOffline)).map((o) => o.ticketId)).toEqual([chennai.id]);

      // Toggling again must not duplicate the offer.
      await t.ok(routes.me.setAvailability, w.techOffline.token, { body: { isOnline: false } });
      await t.ok(routes.me.setAvailability, w.techOffline.token, { body: { isOnline: true } });
      expect(await offersOf(w.techOffline)).toHaveLength(1);
      expect(await recipientsOf(chennai.id)).toHaveLength(3);
    });

    it('tells staff which tickets gained an offer', async () => {
      const chennai = await raise(t, w);
      await raise(t, w, { city: 'Bengaluru', state: 'Karnataka' });
      const goOnline = () =>
        t.ok(routes.me.setAvailability, w.techOffline.token, { body: { isOnline: true } });

      expect(await eventsFor(w.sales, goOnline)).toEqual([
        { type: 'ticket.updated', ticketId: chennai.id, status: 'OPEN' },
      ]);
      // Already offered everything: toggling again announces nothing.
      await t.ok(routes.me.setAvailability, w.techOffline.token, { body: { isOnline: false } });
      expect(await eventsFor(w.sales, goOnline)).toEqual([]);
    });

    it('stops offering new tickets to a technician who went offline', async () => {
      await t.ok(routes.me.setAvailability, w.techA.token, { body: { isOnline: false } });
      const ticket = await raise(t, w);
      expect(await offersOf(w.techA)).toEqual([]);
      expect(ticket.events[1]?.message).toBe('Offered to 1 technician');
    });
  });

  describe('re-broadcast', () => {
    it('reopens declined and expired offers and reaches newly eligible technicians', async () => {
      const ticket = await raise(t, w);
      const [offerA] = await offersOf(w.techA);
      await t.ok(routes.offers.decline, w.techA.token, { params: { id: offerA!.id } });
      t.clock.advanceMinutes(45);
      await sweepExpiredOffers(t.ctx);
      const newcomer = await addTechnician(t, { name: 'Newcomer' });
      // Tech B was offered the job and has since gone offline: their offer is reopened too.
      await t.ok(routes.me.setAvailability, w.techB.token, { body: { isOnline: false } });

      const events = await eventsFor(w.techA, async () => {
        const result = await t.ok(routes.tickets.rebroadcast, w.sales.token, {
          params: { id: ticket.id },
        });
        expect(result).toEqual({ offersCreated: 3 });
      });

      expect(events.filter((e) => e.type === 'offer.created')).toHaveLength(1);
      for (const tech of [w.techA, w.techB, newcomer]) {
        const [offer] = await offersOf(tech);
        expect(offer?.ticketId).toBe(ticket.id);
        expect(new Date(offer!.expiresAt).getTime()).toBe(t.clock.now().getTime() + 30 * 60_000);
      }
      expect(await offersOf(w.techOffline)).toEqual([]);
      const after = await t.ok(routes.tickets.get, w.sales.token, { params: { id: ticket.id } });
      expect(after.events.at(-1)).toMatchObject({
        type: 'BROADCAST',
        message: 'Offered again to 3 technicians',
      });
    });

    it('is only for unclaimed tickets, and only for sales and admin', async () => {
      const ticket = await raise(t, w);
      await accept(t, w.techA, ticket.id);
      const params = { id: ticket.id };
      expect(await t.fail(routes.tickets.rebroadcast, w.sales.token, { params })).toMatchObject({
        status: 409,
        code: 'INVALID_STATE',
      });
      expect((await t.fail(routes.tickets.rebroadcast, w.techB.token, { params })).code).toBe(
        'FORBIDDEN',
      );
      expect(
        (await t.fail(routes.tickets.rebroadcast, w.admin.token, { params: { id: 42 } })).code,
      ).toBe('NOT_FOUND');
    });
  });

  describe('manual assignment', () => {
    it('assigns an unclaimed ticket and closes its pending offers', async () => {
      const ticket = await raise(t, w);

      const events = await eventsFor(w.techA, async () => {
        const assigned = await t.ok(routes.tickets.assign, w.admin.token, {
          params: { id: ticket.id },
          body: { technicianId: w.techOffline.id },
        });
        expect(assigned).toMatchObject({ status: 'ASSIGNED', assigneeId: w.techOffline.id });
        expect(assigned.events.at(-1)).toMatchObject({
          type: 'ASSIGNED_MANUALLY',
          message: 'Assigned to Tech Offline by Admin Person',
        });
      });

      expect(events).toEqual([
        {
          type: 'offer.closed',
          offerId: expect.any(String),
          ticketId: ticket.id,
          reason: 'ASSIGNED_MANUALLY',
        },
      ]);
      expect(await offersOf(w.techA)).toEqual([]);
      const mine = await t.ok(routes.me.tickets, w.techOffline.token);
      expect(mine.items.map((item) => item.id)).toEqual([ticket.id]);
    });

    it('does not tell the technician who got the job that it went to someone else', async () => {
      const ticket = await raise(t, w);
      const assignToA = () =>
        t.ok(routes.tickets.assign, w.admin.token, {
          params: { id: ticket.id },
          body: { technicianId: w.techA.id },
        });

      // Tech A held a pending offer: it closes, but the only thing they hear is that the
      // ticket is now theirs.
      expect(await eventsFor(w.techA, assignToA)).toEqual([
        { type: 'ticket.updated', ticketId: ticket.id, status: 'ASSIGNED' },
      ]);
      expect(await offersOf(w.techA)).toEqual([]);
      expect((await recipientsOf(ticket.id)).every((r) => r.status === 'EXPIRED')).toBe(true);
    });

    it('refuses a ticket that is already claimed and an unknown technician', async () => {
      const ticket = await raise(t, w);
      const params = { id: ticket.id };
      const unknown = await t.fail(routes.tickets.assign, w.admin.token, {
        params,
        body: { technicianId: w.sales.id },
      });
      expect(unknown.code).toBe('VALIDATION_ERROR');
      expect(unknown.details.fieldErrors).toHaveProperty('technicianId');

      await accept(t, w.techA, ticket.id);
      const claimed = await t.fail(routes.tickets.assign, w.admin.token, {
        params,
        body: { technicianId: w.techB.id },
      });
      expect(claimed).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    });
  });

  describe('cancel', () => {
    it('cancels an unclaimed ticket and withdraws its offers', async () => {
      const ticket = await raise(t, w);

      const events = await eventsFor(w.techA, async () => {
        const cancelled = await t.ok(routes.tickets.cancel, w.sales.token, {
          params: { id: ticket.id },
          body: { reason: 'Raised twice by mistake' },
        });
        expect(cancelled.status).toBe('CANCELLED');
        expect(cancelled.events.at(-1)).toMatchObject({
          type: 'CANCELLED',
          message: 'Cancelled: Raised twice by mistake',
        });
      });

      expect(events).toEqual([
        {
          type: 'offer.closed',
          offerId: expect.any(String),
          ticketId: ticket.id,
          reason: 'CANCELLED',
        },
      ]);
      expect(await offersOf(w.techA)).toEqual([]);
      const again = await t.fail(routes.tickets.cancel, w.sales.token, {
        params: { id: ticket.id },
        body: { reason: 'Again' },
      });
      expect(again).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    });

    it('moves an assigned ticket to the technician closed tab', async () => {
      const ticket = await raise(t, w);
      await accept(t, w.techA, ticket.id);
      await t.ok(routes.tickets.cancel, w.admin.token, {
        params: { id: ticket.id },
        body: { reason: 'Customer postponed' },
      });

      const open = await t.ok(routes.me.tickets, w.techA.token, { query: { bucket: 'open' } });
      const closed = await t.ok(routes.me.tickets, w.techA.token, { query: { bucket: 'closed' } });
      expect(open.items).toEqual([]);
      expect(closed.items.map((item) => item.status)).toEqual(['CANCELLED']);
    });
  });
});
