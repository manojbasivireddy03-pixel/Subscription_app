import { type RealtimeEvent, routes } from '@fsm/contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sweepExpiredOffers } from '../src/modules/dispatch/service';
import { createTestApp, type TestApp } from './helpers/app';
import { accept, raise } from './helpers/flows';
import { addTechnician, createWorld, type Person, ticketBody, type World } from './helpers/world';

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
      expect(ticket.events[0]?.actorName).toBe('Admin Person');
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

      await t.ok(routes.offers.decline, w.techA.token, {
        params: { id: offerA!.id },
        body: { reason: 'Busy elsewhere' },
      });
      await t.ok(routes.offers.decline, w.techA.token, {
        params: { id: offerA!.id },
        body: { reason: 'Busy elsewhere' },
      });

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
        t.ok(routes.offers.decline, w.techA.token, {
          params: { id: offerA!.id },
          body: { reason: 'Busy elsewhere' },
        });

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
      await t.ok(routes.offers.decline, w.techA.token, {
        params: { id: offerA!.id },
        body: { reason: 'Busy elsewhere' },
      });
      t.clock.advanceMinutes(45);
      await sweepExpiredOffers(t.ctx);
      const newcomer = await addTechnician(t, { name: 'Newcomer' });
      // Tech B was offered the job and has since gone offline: their offer is reopened too.
      await t.ok(routes.me.setAvailability, w.techB.token, { body: { isOnline: false } });

      const events = await eventsFor(w.techA, async () => {
        const result = await t.ok(routes.tickets.rebroadcast, w.admin.token, {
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

    it('is only for unclaimed tickets, and only for admins', async () => {
      const ticket = await raise(t, w);
      await accept(t, w.techA, ticket.id);
      const params = { id: ticket.id };
      expect(await t.fail(routes.tickets.rebroadcast, w.admin.token, { params })).toMatchObject({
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

  describe('admin dispatch', () => {
    const offerTo = (ticketId: number, tech: Person) =>
      t.ok(routes.tickets.assign, w.admin.token, {
        params: { id: ticketId },
        body: { technicianId: tech.id },
      });
    const raiseLater = () => raise(t, w, { dispatch: { mode: 'LATER' } });
    const alertsOf = async (person: Person) =>
      (await t.ok(routes.notifications.list, person.token)).items;
    const reject = async (tech: Person, ticketId: number, reason = 'On leave this week') => {
      const offer = (await offersOf(tech)).find((o) => o.ticketId === ticketId);
      expect(offer, `no offer of ${ticketId} for ${tech.name}`).toBeDefined();
      return t.ok(routes.offers.decline, tech.token, {
        params: { id: offer!.id },
        body: { reason },
      });
    };

    it('keeps a ticket raised for later with nobody, not even technicians coming online', async () => {
      const ticket = await raiseLater();
      expect(ticket).toMatchObject({ status: 'PENDING_DISPATCH', dispatchMode: null });
      expect(ticket.events.map((e) => e.type)).toEqual(['CREATED']);
      expect(await offersOf(w.techA)).toEqual([]);

      await t.ok(routes.me.setAvailability, w.techOffline.token, { body: { isOnline: true } });
      expect(await offersOf(w.techOffline)).toEqual([]);
    });

    it('offers the job to the chosen technician only, who must accept it', async () => {
      const ticket = await raise(t, w);
      const heard = await eventsFor(w.techOffline, async () => {
        const offered = await offerTo(ticket.id, w.techOffline);
        expect(offered).toMatchObject({
          status: 'OPEN',
          dispatchMode: 'DIRECT',
          assigneeId: null,
        });
        expect(offered.events.at(-1)).toMatchObject({
          type: 'OFFERED',
          message: 'Offered to Tech Offline by Admin Person',
        });
      });
      // Not yet theirs, so no ticket.updated: just the offer and its alert.
      expect(heard.map((e) => e.type)).toEqual(['offer.created', 'notification.created']);

      // Everyone else's city-wide offer is withdrawn.
      expect(await offersOf(w.techA)).toEqual([]);
      const [offer] = await offersOf(w.techOffline);
      expect(offer).toMatchObject({ direct: true, offeredByName: 'Admin Person' });
      const [alert] = await alertsOf(w.techOffline);
      expect(alert).toMatchObject({ kind: 'JOB_OFFERED', ticketId: ticket.id, readAt: null });
      expect(alert?.title).toBe(`New job: ${ticket.vehicleNumber}`);

      // A direct offer is not shared with technicians who come online.
      await t.ok(routes.me.setAvailability, w.techB.token, { body: { isOnline: false } });
      await t.ok(routes.me.setAvailability, w.techB.token, { body: { isOnline: true } });
      expect(await offersOf(w.techB)).toEqual([]);

      const accepted = await accept(t, w.techOffline, ticket.id);
      expect(accepted).toMatchObject({ status: 'ASSIGNED', assigneeId: w.techOffline.id });
      expect(accepted.dispatchMode).toBeNull();
      const [toAdmin] = await alertsOf(w.admin);
      expect(toAdmin).toMatchObject({ kind: 'OFFER_ACCEPTED', ticketId: ticket.id });
      expect(toAdmin?.title).toBe(`Tech Offline accepted ${ticket.vehicleNumber}`);
    });

    it('sends a rejected job back to the admins with the reason', async () => {
      const ticket = await raiseLater();
      await offerTo(ticket.id, w.techA);

      const missing = await t.fail(routes.offers.decline, w.techA.token, {
        params: { id: (await offersOf(w.techA))[0]!.id },
        body: { reason: '' },
      });
      expect(missing.code).toBe('VALIDATION_ERROR');

      await reject(w.techA, ticket.id, 'Van is in the workshop');
      const after = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
      expect(after).toMatchObject({ status: 'PENDING_DISPATCH', dispatchMode: null });
      expect(after.events.at(-1)).toMatchObject({
        type: 'DECLINED',
        message: 'Rejected by Tech A: Van is in the workshop',
      });
      const [recipient] = await recipientsOf(ticket.id);
      expect(recipient).toMatchObject({
        technicianName: 'Tech A',
        status: 'DECLINED',
        direct: true,
        declineReason: 'Van is in the workshop',
      });
      const [alert] = await alertsOf(w.admin);
      expect(alert).toMatchObject({ kind: 'OFFER_DECLINED', ticketId: ticket.id });
      expect(alert?.body).toContain('Van is in the workshop');

      // The admin chooses again, even the same technician.
      await offerTo(ticket.id, w.techA);
      expect((await offersOf(w.techA)).map((o) => o.ticketId)).toEqual([ticket.id]);
    });

    it('leaves a city-wide job on offer to the others when one technician rejects it', async () => {
      const ticket = await raise(t, w);
      await reject(w.techA, ticket.id);
      const after = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
      expect(after).toMatchObject({ status: 'OPEN', dispatchMode: 'BROADCAST' });
      expect(await alertsOf(w.admin)).toEqual([]);
    });

    it('gives an unanswered direct offer back to the admins when it expires', async () => {
      const ticket = await raiseLater();
      await offerTo(ticket.id, w.techA);
      t.clock.advanceMinutes(31);
      expect(await sweepExpiredOffers(t.ctx)).toBe(1);

      const after = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
      expect(after.status).toBe('PENDING_DISPATCH');
      expect(after.events.at(-1)).toMatchObject({
        type: 'OFFER_EXPIRED',
        message: 'Tech A did not answer within 30 minutes',
      });
      expect((await alertsOf(w.admin))[0]).toMatchObject({ kind: 'OFFER_EXPIRED' });
    });

    it('takes an accepted job back from a technician who has not started', async () => {
      const ticket = await raise(t, w, {
        dispatch: { mode: 'TECHNICIAN', technicianId: w.techA.id },
      });
      expect(ticket).toMatchObject({ status: 'OPEN', dispatchMode: 'DIRECT' });
      await accept(t, w.techA, ticket.id);

      const heardByA = await eventsFor(w.techA, () => offerTo(ticket.id, w.techB));
      expect(heardByA.map((e) => e.type)).toEqual(['notification.created', 'ticket.updated']);
      expect((await alertsOf(w.techA))[0]).toMatchObject({
        kind: 'JOB_WITHDRAWN',
        ticketId: ticket.id,
      });
      const mine = await t.ok(routes.me.tickets, w.techA.token);
      expect(mine.items).toEqual([]);
      expect(
        (await t.fail(routes.tickets.get, w.techA.token, { params: { id: ticket.id } })).code,
      ).toBe('FORBIDDEN');

      const taken = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
      expect(taken.events.slice(-2).map((e) => e.type)).toEqual(['WITHDRAWN', 'OFFERED']);
      await accept(t, w.techB, ticket.id);
    });

    it('refuses a started ticket, the current holder again, and an unknown technician', async () => {
      const ticket = await raise(t, w);
      const params = { id: ticket.id };
      const unknown = await t.fail(routes.tickets.assign, w.admin.token, {
        params,
        body: { technicianId: w.sales.id },
      });
      expect(unknown.code).toBe('VALIDATION_ERROR');
      expect(unknown.details.fieldErrors).toHaveProperty('technicianId');

      await accept(t, w.techA, ticket.id);
      const same = await t.fail(routes.tickets.assign, w.admin.token, {
        params,
        body: { technicianId: w.techA.id },
      });
      expect(same).toMatchObject({ status: 409, code: 'INVALID_STATE' });

      await t.ok(routes.tickets.completeStep, w.techA.token, {
        params: { id: ticket.id, workflow: 'GPS', step: 'VEHICLE_TYPE' },
        body: { vehicleType: 'TRUCK', batteryVoltage: '24V' },
      });
      const started = await t.fail(routes.tickets.assign, w.admin.token, {
        params,
        body: { technicianId: w.techB.id },
      });
      expect(started).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    });

    it('offers every vehicle of a sale to one technician and reports what it skipped', async () => {
      const first = await raiseLater();
      const second = await raiseLater();
      const taken = await raise(t, w);
      await accept(t, w.techA, taken.id);
      await t.ok(routes.tickets.completeStep, w.techA.token, {
        params: { id: taken.id, workflow: 'GPS', step: 'VEHICLE_TYPE' },
        body: { vehicleType: 'TRUCK', batteryVoltage: '24V' },
      });

      const result = await t.ok(routes.tickets.bulkAssign, w.admin.token, {
        body: { ticketIds: [first.id, second.id, taken.id], technicianId: w.techB.id },
      });
      expect(result.offered).toEqual([first.id, second.id]);
      expect(result.skipped).toEqual([{ ticketId: taken.id, reason: expect.any(String) }]);
      expect((await offersOf(w.techB)).map((o) => o.ticketId).sort()).toEqual(
        [first.id, second.id].sort(),
      );
    });

    it('leaves raising and dispatching to admins', async () => {
      const ticket = await raiseLater();
      const params = { id: ticket.id };
      const refused = [
        await t.fail(routes.tickets.create, w.sales.token, { body: ticketBody() }),
        await t.fail(routes.tickets.assign, w.sales.token, {
          params,
          body: { technicianId: w.techA.id },
        }),
        await t.fail(routes.tickets.bulkAssign, w.sales.token, {
          body: { ticketIds: [ticket.id], technicianId: w.techA.id },
        }),
        await t.fail(routes.tickets.rebroadcast, w.sales.token, { params }),
        await t.fail(routes.tickets.cancel, w.sales.token, {
          params,
          body: { reason: 'Not needed' },
        }),
      ];
      expect(refused.map((failure) => failure.code)).toEqual(Array(5).fill('FORBIDDEN'));
      // Sales still see the tickets their sales raised.
      expect((await t.ok(routes.tickets.get, w.sales.token, { params })).id).toBe(ticket.id);
    });

    it('lets the admin offer a waiting ticket to the whole city instead', async () => {
      const ticket = await raiseLater();
      const { offersCreated } = await t.ok(routes.tickets.rebroadcast, w.admin.token, {
        params: { id: ticket.id },
      });
      expect(offersCreated).toBe(2);
      const after = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
      expect(after).toMatchObject({ status: 'OPEN', dispatchMode: 'BROADCAST' });
    });

    it('withdraws a direct offer when the admin offers the job to the city', async () => {
      const ticket = await raiseLater();
      await offerTo(ticket.id, w.techOffline);
      const heard = await eventsFor(w.techOffline, () =>
        t.ok(routes.tickets.rebroadcast, w.admin.token, { params: { id: ticket.id } }),
      );
      expect(heard).toContainEqual(
        expect.objectContaining({ type: 'offer.closed', reason: 'WITHDRAWN' }),
      );
    });
  });

  describe('notifications', () => {
    it('counts unread alerts, marks one or all read, and keeps them private', async () => {
      const ticket = await raise(t, w, { dispatch: { mode: 'LATER' } });
      for (const tech of [w.techA, w.techB]) {
        await t.ok(routes.tickets.assign, w.admin.token, {
          params: { id: ticket.id },
          body: { technicianId: tech.id },
        });
      }
      let mine = await t.ok(routes.notifications.list, w.techA.token);
      expect(mine.unread).toBe(1);
      const first = mine.items[0]!;
      expect(
        (await t.fail(routes.notifications.markRead, w.techB.token, { params: { id: first.id } }))
          .code,
      ).toBe('NOT_FOUND');

      const read = await t.ok(routes.notifications.markRead, w.techA.token, {
        params: { id: first.id },
      });
      expect(read.readAt).not.toBeNull();
      mine = await t.ok(routes.notifications.list, w.techA.token, {
        query: { unreadOnly: 'true' },
      });
      // Losing an offer they never accepted closes it on the phone; it is not an alert.
      expect(mine.items).toEqual([]);
      expect(mine.unread).toBe(0);

      expect((await t.ok(routes.notifications.list, w.techB.token)).unread).toBe(1);
      await t.ok(routes.notifications.markAllRead, w.techB.token);
      expect((await t.ok(routes.notifications.list, w.techB.token)).unread).toBe(0);
    });
  });

  describe('cancel', () => {
    it('cancels an unclaimed ticket and withdraws its offers', async () => {
      const ticket = await raise(t, w);

      const events = await eventsFor(w.techA, async () => {
        const cancelled = await t.ok(routes.tickets.cancel, w.admin.token, {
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
      const again = await t.fail(routes.tickets.cancel, w.admin.token, {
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
