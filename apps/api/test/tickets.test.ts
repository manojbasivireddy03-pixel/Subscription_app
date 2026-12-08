import { type MyTicketsQuery, routes, type TicketListQuery } from '@fsm/contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import {
  accept,
  approve,
  completeGpsWorkflow,
  raise,
  raiseAndAccept,
  step,
  submit,
} from './helpers/flows';
import { addDevice, addTechnician, createWorld, type Person, type World } from './helpers/world';

describe('tickets, counters and roster', () => {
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

  async function closedInstall(tech: Person) {
    const tracker = await addDevice(t, { type: 'AIS', holder: tech });
    const ticket = await raiseAndAccept(t, w, tech, { plan: 'AIS' });
    await completeGpsWorkflow(t, tech, ticket, tracker.identifier);
    await submit(t, tech, ticket.id);
    return approve(t, w, ticket.id);
  }

  describe('console ticket list', () => {
    it('filters by status, type, plan, city and assignee, newest first by default', async () => {
      const open = await raise(t, w, { plan: 'AIS' });
      t.clock.advanceMinutes(1);
      const assigned = await raiseAndAccept(t, w, w.techA, { plan: 'NON_AIS' });
      t.clock.advanceMinutes(1);
      const blr = await raise(t, w, {
        type: 'SERVICE',
        plan: 'DASHCAM',
        city: 'Bengaluru',
        state: 'Karnataka',
      });
      const list = (query: TicketListQuery) => t.ok(routes.tickets.list, w.sales.token, { query });

      const all = await list({});
      expect(all.total).toBe(3);
      expect(all.items.map((i) => i.id)).toEqual([blr.id, assigned.id, open.id]);
      expect((await list({ sort: 'asc' })).items.map((i) => i.id)).toEqual([
        open.id,
        assigned.id,
        blr.id,
      ]);

      expect((await list({ status: 'OPEN' })).items.map((i) => i.id)).toEqual([blr.id, open.id]);
      expect((await list({ type: 'SERVICE' })).items.map((i) => i.id)).toEqual([blr.id]);
      expect((await list({ plan: 'NON_AIS' })).items.map((i) => i.id)).toEqual([assigned.id]);
      expect((await list({ city: 'bengaluru' })).items.map((i) => i.id)).toEqual([blr.id]);
      const mine = await list({ assigneeId: w.techA.id });
      expect(mine.items).toHaveLength(1);
      expect(mine.items[0]).toMatchObject({
        id: assigned.id,
        assigneeName: 'Tech A',
        status: 'ASSIGNED',
        foPhone: '9876500000',
      });
      expect(
        (await t.fail(routes.tickets.list, w.sales.token, { query: { assigneeId: 'x' } })).code,
      ).toBe('VALIDATION_ERROR');
    });

    it('searches by vehicle number, owner name, owner phone and ticket number', async () => {
      const target = await raise(t, w, {
        vehicleNumber: 'KA 51 MC 7788',
        foName: 'Lakeview Logistics',
        foPhone: '9123456780',
      });
      await raise(t, w);
      const search = async (q: string) =>
        (await t.ok(routes.tickets.list, w.admin.token, { query: { q } })).items.map((i) => i.id);

      expect(target.vehicleNumber).toBe('KA51MC7788');
      expect(await search('ka51 mc')).toEqual([target.id]);
      expect(await search('lakeview')).toEqual([target.id]);
      expect(await search('912345')).toEqual([target.id]);
      expect(await search(String(target.id))).toEqual([target.id]);
      expect(await search('100%')).toEqual([]);
    });

    it('pages the list and reports the full total', async () => {
      for (let i = 0; i < 5; i += 1) await raise(t, w);
      const first = await t.ok(routes.tickets.list, w.sales.token, {
        query: { pageSize: 2, page: 1 },
      });
      const last = await t.ok(routes.tickets.list, w.sales.token, {
        query: { pageSize: 2, page: 3 },
      });
      expect(first.total).toBe(5);
      expect(first.items).toHaveLength(2);
      expect(last.items).toHaveLength(1);
    });
  });

  describe("technician's tickets", () => {
    it('splits open and closed, sorts by due date, and filters', async () => {
      const later = await raiseAndAccept(t, w, w.techA, {
        plan: 'AIS',
        dueDate: '2026-07-20',
        vehicleNumber: 'TN22AA1111',
      });
      const sooner = await raiseAndAccept(t, w, w.techA, {
        type: 'SERVICE',
        plan: 'NON_AIS',
        dueDate: '2026-07-05',
        vehicleNumber: 'TN33BB2222',
      });
      const closed = await closedInstall(w.techA);
      await raiseAndAccept(t, w, w.techB);
      const mine = (query: MyTicketsQuery = {}) =>
        t.ok(routes.me.tickets, w.techA.token, { query });

      const open = await mine();
      expect(open.items.map((i) => i.id)).toEqual([sooner.id, later.id]);
      expect(open.total).toBe(2);
      expect((await mine({ sort: 'desc' })).items.map((i) => i.id)).toEqual([later.id, sooner.id]);
      expect((await mine({ q: 'tn 33' })).items.map((i) => i.id)).toEqual([sooner.id]);
      expect((await mine({ type: 'SERVICE' })).items.map((i) => i.id)).toEqual([sooner.id]);
      expect((await mine({ plan: 'AIS' })).items.map((i) => i.id)).toEqual([later.id]);

      const closedTab = await mine({ bucket: 'closed' });
      expect(closedTab.items.map((i) => i.id)).toEqual([closed.id]);
      expect(closedTab.items[0]).toMatchObject({ status: 'CLOSED', assigneeName: 'Tech A' });
      expect(closedTab.items[0]?.closedAt).not.toBeNull();
    });

    it('keeps a submitted ticket under Open tickets until it is closed', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
      await submit(t, w.techA, ticket.id);
      const open = await t.ok(routes.me.tickets, w.techA.token);
      expect(open.items.map((i) => i.status)).toEqual(['IN_REVIEW']);
    });
  });

  describe('account counters', () => {
    it('counts open, in review, rework, closed and pending offers without overlap', async () => {
      await closedInstall(w.techA);
      t.clock.advance(40 * 24 * 60 * 60 * 1000);
      await closedInstall(w.techA);

      await raiseAndAccept(t, w, w.techA);
      const started = await raiseAndAccept(t, w, w.techA);
      await step(t, w.techA, started.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'TRUCK',
        batteryVoltage: '24V',
      });
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const reviewed = await raiseAndAccept(t, w, w.techA);
      await completeGpsWorkflow(t, w.techA, reviewed, tracker.identifier);
      await submit(t, w.techA, reviewed.id);
      const tracker2 = await addDevice(t, { type: 'AIS', holder: w.techA });
      const rejected = await raiseAndAccept(t, w, w.techA);
      await completeGpsWorkflow(t, w.techA, rejected, tracker2.identifier);
      await submit(t, w.techA, rejected.id);
      await t.ok(routes.tickets.review, w.admin.token, {
        params: { id: rejected.id },
        body: { decision: 'REJECT', note: 'Blurred photos' },
      });
      await raise(t, w);
      await raise(t, w);

      expect(await t.ok(routes.me.stats, w.techA.token)).toEqual({
        open: 2,
        inReview: 1,
        rework: 1,
        closedThisMonth: 1,
        closedTotal: 2,
        pendingOffers: 2,
      });
      expect((await t.ok(routes.me.stats, w.techBlr.token)).closedTotal).toBe(0);
    });
  });

  describe('dashboard and roster', () => {
    it('summarises tickets, technicians and stock for the console home page', async () => {
      await closedInstall(w.techA);
      await raise(t, w);
      await raise(t, w, { dispatch: { mode: 'LATER' } });
      await raiseAndAccept(t, w, w.techB);
      await addDevice(t, { type: 'AIS' });
      await addDevice(t, { type: 'RELAY' });
      await addDevice(t, { type: 'AIS', holder: w.techB });

      expect(await t.ok(routes.dashboard.summary, w.admin.token)).toEqual({
        awaitingDispatch: 1,
        unclaimed: 1,
        assigned: 1,
        inProgress: 0,
        inReview: 0,
        rework: 0,
        closedThisWeek: 1,
        techniciansOnline: 3,
        techniciansTotal: 4,
        devicesInStock: 2,
      });

      // A week later the closed ticket no longer counts as "this week".
      t.clock.advance(8 * 24 * 60 * 60 * 1000);
      expect((await t.ok(routes.dashboard.summary, w.sales.token)).closedThisWeek).toBe(0);
    });

    it('lists technicians with their workload', async () => {
      await closedInstall(w.techA);
      await raiseAndAccept(t, w, w.techA);
      await addDevice(t, { type: 'AIS', holder: w.techA });
      await addDevice(t, { type: 'AIS', holder: w.techA, status: 'LOST' });

      const { items } = await t.ok(routes.technicians.list, w.sales.token);
      expect(items.map((i) => i.name)).toEqual([
        'Tech A',
        'Tech B',
        'Tech Bengaluru',
        'Tech Offline',
      ]);
      expect(items[0]).toMatchObject({
        id: w.techA.id,
        role: 'TECHNICIAN',
        city: 'Chennai',
        isOnline: true,
        openTickets: 1,
        inReviewTickets: 0,
        closedTickets: 1,
        devicesHeld: 1,
      });
      expect(items[3]).toMatchObject({ isOnline: false, openTickets: 0, devicesHeld: 0 });
    });

    it('onboards a technician who can then sign in, go online and receive offers', async () => {
      const created = await t.ok(routes.technicians.create, w.admin.token, {
        body: {
          name: '  Ravi Shankar ',
          phone: '+91 98111 22334',
          email: ' Ravi@Example.com ',
          city: 'Chennai',
        },
      });
      expect(created).toMatchObject({
        name: 'Ravi Shankar',
        phone: '9811122334',
        email: 'ravi@example.com',
        city: 'Chennai',
        isOnline: false,
        openTickets: 0,
        devicesHeld: 0,
      });

      const duplicate = await t.fail(routes.technicians.create, w.admin.token, {
        body: {
          name: 'Someone Else',
          phone: '9811122334',
          email: 'someone@example.com',
          city: 'Chennai',
        },
      });
      expect(duplicate.code).toBe('VALIDATION_ERROR');
      expect(duplicate.details.fieldErrors).toHaveProperty('phone');

      const ticket = await raise(t, w);
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, {
        body: { phone: '9811122334' },
      });
      const session = await t.ok(routes.auth.verifyOtp, null, {
        body: { phone: '9811122334', code: devCode },
      });
      expect((await t.ok(routes.me.offers, session.token)).items).toEqual([]);

      await t.ok(routes.me.setAvailability, session.token, { body: { isOnline: true } });
      const offers = await t.ok(routes.me.offers, session.token);
      expect(offers.items.map((o) => o.ticketId)).toEqual([ticket.id]);
      const mine = await accept(t, { name: created.name, token: session.token }, ticket.id);
      expect(mine.assigneeName).toBe('Ravi Shankar');
    });

    it('lets the admin edit a technician, and block and unblock their sign-in', async () => {
      const tech = await addTechnician(t, { name: 'Blocked Later', city: 'Chennai' });
      const edited = await t.ok(routes.technicians.update, w.admin.token, {
        params: { id: tech.id },
        body: { name: 'Karthik Raja', city: 'Coimbatore' },
      });
      expect(edited).toMatchObject({ name: 'Karthik Raja', city: 'Coimbatore', active: true });

      const taken = await t.fail(routes.technicians.update, w.admin.token, {
        params: { id: tech.id },
        body: { phone: w.techA.row.phone! },
      });
      expect(taken.details.fieldErrors).toHaveProperty('phone');

      const blocked = await t.ok(routes.technicians.update, w.admin.token, {
        params: { id: tech.id },
        body: { active: false },
      });
      expect(blocked).toMatchObject({ active: false, isOnline: false });
      // Signed out at once, gone from the pickers, still on the admin's roster.
      expect((await t.fail(routes.me.stats, tech.token)).code).toBe('UNAUTHENTICATED');
      const pickers = await t.ok(routes.technicians.list, w.admin.token);
      expect(pickers.items.some((x) => x.id === tech.id)).toBe(false);
      const roster = await t.ok(routes.technicians.list, w.admin.token, {
        query: { includeBlocked: 'true' },
      });
      expect(roster.items.find((x) => x.id === tech.id)?.active).toBe(false);

      await t.ok(routes.technicians.update, w.admin.token, {
        params: { id: tech.id },
        body: { active: true },
      });
      await t.ok(routes.me.stats, tech.token);
    });

    it('keeps technician changes to the admin', async () => {
      const failure = await t.fail(routes.technicians.update, w.sales.token, {
        params: { id: w.techA.id },
        body: { active: false },
      });
      expect(failure.code).toBe('FORBIDDEN');
      const missing = await t.fail(routes.technicians.update, w.admin.token, {
        params: { id: w.admin.id },
        body: { name: 'Not a technician' },
      });
      expect(missing.code).toBe('NOT_FOUND');
    });
  });
});
