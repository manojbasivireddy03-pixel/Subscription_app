import {
  isValidImei,
  requiredPhotoSlots,
  routes,
  type TicketDetail,
  TicketStatus,
  type TicketSummary,
} from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEMO_PASSWORD,
  isDatabaseEmpty,
  seedDemoData,
  seedIfEmpty,
  wipeDatabase,
} from '../src/db/demo';
import { createTestApp, type TestApp } from './helpers/app';
import { CHENNAI, type SignedIn, sim, step, stepStatuses } from './helpers/flows';

describe('demo data', () => {
  let t: TestApp;
  let adminToken: string;
  let tickets: TicketSummary[];

  beforeAll(async () => {
    t = await createTestApp();
    expect(await isDatabaseEmpty(t.ctx.db)).toBe(true);
    await seedDemoData(t.ctx, { passwordRounds: 4 });
    adminToken = await staffToken('admin@example.com');
    tickets = (
      await t.ok(routes.tickets.list, adminToken, { query: { pageSize: 100, sort: 'asc' } })
    ).items;
  });
  afterAll(() => t.close());

  async function staffToken(email: string): Promise<string> {
    const session = await t.ok(routes.auth.login, null, {
      body: { email, password: DEMO_PASSWORD },
    });
    return session.token;
  }

  async function technician(phone: string): Promise<SignedIn> {
    const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
    const session = await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: devCode } });
    return { name: session.user.name, token: session.token };
  }

  const detail = (id: number): Promise<TicketDetail> =>
    t.ok(routes.tickets.get, adminToken, { params: { id } });
  const oneWith = (match: Partial<TicketSummary>) => {
    const found = tickets.find((ticket) =>
      Object.entries(match).every(([key, value]) => ticket[key as keyof TicketSummary] === value),
    );
    expect(found, JSON.stringify(match)).toBeDefined();
    return found!;
  };

  it('seeds the two staff logins and the four technicians', async () => {
    for (const email of ['sales@example.com', 'admin@example.com']) {
      expect(await staffToken(email)).toEqual(expect.any(String));
    }
    const roster = await t.ok(routes.technicians.list, adminToken);
    expect(roster.items.map((i) => [i.phone, i.city, i.isOnline])).toEqual([
      ['9000000001', 'Chennai', true],
      ['9000000003', 'Chennai', false],
      ['9000000002', 'Chennai', true],
      ['9000000004', 'Bengaluru', true],
    ]);
  });

  it('numbers tickets from 1000001 and covers every status', () => {
    expect(tickets[0]?.id).toBe(1_000_001);
    expect(tickets.map((ticket) => ticket.id)).toEqual(tickets.map((_, i) => 1_000_001 + i));
    expect(new Set(tickets.map((ticket) => ticket.status))).toEqual(new Set(TicketStatus.options));
    expect(tickets.filter((ticket) => ticket.status === 'CLOSED').length).toBeGreaterThanOrEqual(3);
  });

  it('gives the tickets and devices named in the README the same numbers on every seed', async () => {
    const byId = new Map(tickets.map((ticket) => [ticket.id, ticket.status]));
    expect(Object.fromEntries(byId)).toMatchObject({
      1000003: 'ASSIGNED',
      1000005: 'CANCELLED',
      1000008: 'IN_PROGRESS',
      1000009: 'ASSIGNED',
      1000010: 'ASSIGNED',
      1000011: 'REWORK',
      1000012: 'IN_REVIEW',
      1000014: 'IN_REVIEW',
      1000015: 'OPEN',
      1000016: 'OPEN',
      1000017: 'OPEN',
      1000018: 'PENDING_DISPATCH',
    });
    expect((await detail(1_000_008)).devices[0]?.identifier).toBe('359990100001519');
    expect((await detail(1_000_003)).existingDeviceIdentifier).toBe('359990200003506');
    expect((await detail(1_000_014)).existingDeviceIdentifier).toBe('359990100001501');

    const first = await technician('9000000001');
    const held = await t.ok(routes.me.inventory, first.token, { query: { type: 'AIS' } });
    expect(held.items.map((d) => d.identifier)).toEqual(
      expect.arrayContaining(['359990100001014', '359990100001022']),
    );
    const stock = await t.ok(routes.devices.list, adminToken, {
      query: { status: 'IN_STOCK', type: 'FUEL_SENSOR' },
    });
    expect(stock.items.map((d) => d.identifier).sort()).toEqual([
      'FS-000001',
      'FS-000002',
      'FS-000003',
    ]);
  });

  it('leaves live offers on the unclaimed tickets and expired ones on the stale one', async () => {
    const tech1 = await technician('9000000001');
    const tech4 = await technician('9000000004');
    const chennaiOffers = (await t.ok(routes.me.offers, tech1.token)).items;
    const bengaluruOffers = (await t.ok(routes.me.offers, tech4.token)).items;
    expect(chennaiOffers).toHaveLength(1);
    expect(chennaiOffers[0]).toMatchObject({
      city: 'Chennai',
      plan: 'AIS',
      relayInstallation: true,
    });
    expect(bengaluruOffers.map((o) => o.plan)).toEqual(['DASHCAM']);

    const unclaimed = tickets.filter((ticket) => ticket.status === 'OPEN');
    expect(unclaimed).toHaveLength(3);
    const stale = unclaimed.find(
      (ticket) => ticket.id !== chennaiOffers[0]?.ticketId && ticket.city === 'Chennai',
    );
    const recipients = await t.ok(routes.tickets.offers, adminToken, { params: { id: stale!.id } });
    expect(recipients.items.map((r) => r.status)).toEqual(['EXPIRED', 'EXPIRED', 'EXPIRED']);
  });

  it('gives every technician free devices of several types and keeps some in stock', async () => {
    for (const phone of ['9000000001', '9000000002', '9000000003']) {
      const inventory = await t.ok(routes.me.inventory, (await technician(phone)).token);
      expect(inventory.byType.AIS, phone).toBeGreaterThanOrEqual(2);
      expect(inventory.byType.NON_AIS, phone).toBeGreaterThanOrEqual(2);
      expect(inventory.byType.AIS_4G, phone).toBeGreaterThanOrEqual(2);
      expect(inventory.byType.FUEL_SENSOR, phone).toBeGreaterThanOrEqual(2);
      expect(inventory.byType.DASHCAM, phone).toBeGreaterThanOrEqual(1);
    }
    const first = await t.ok(routes.me.inventory, (await technician('9000000001')).token, {
      query: { bucket: 'lost' },
    });
    expect(first.totals.lost).toBe(1);

    const stock = await t.ok(routes.devices.list, adminToken, {
      query: { status: 'IN_STOCK', pageSize: 100 },
    });
    expect(new Set(stock.items.map((d) => d.type)).size).toBe(6);
    const all = await t.ok(routes.devices.list, adminToken, { query: { pageSize: 100 } });
    const imeis = all.items.filter((d) => d.type !== 'FUEL_SENSOR' && d.type !== 'RELAY');
    expect(imeis.every((d) => isValidImei(d.identifier))).toBe(true);
  });

  it('builds mid-flow tickets through the engine: steps, bindings, photos and timeline agree', async () => {
    const inProgress = await detail(oneWith({ status: 'IN_PROGRESS', plan: 'FUEL_SENSOR' }).id);
    expect(stepStatuses(inProgress, 'GPS').slice(0, 3)).toEqual([
      'COMPLETED',
      'COMPLETED',
      'AVAILABLE',
    ]);
    expect(inProgress.workflows.map((wf) => wf.status)).toEqual(['AVAILABLE', 'LOCKED']);
    expect(inProgress.devices).toHaveLength(1);
    expect(inProgress.events.map((e) => e.type)).toEqual([
      'CREATED',
      'BROADCAST',
      'ACCEPTED',
      'STEP_COMPLETED',
      'STEP_COMPLETED',
    ]);

    const rework = await detail(oneWith({ status: 'REWORK' }).id);
    expect(rework.review).toMatchObject({ decision: 'REJECT' });
    expect(rework.review?.note).toMatch(/Retake/);
    expect(stepStatuses(rework, 'GPS').at(-1)).toBe('AVAILABLE');
    expect(rework.photos).toHaveLength(requiredPhotoSlots('GPS', rework.plan).length);
    const photo = await t.app.inject({ method: 'GET', url: rework.photos[0]!.url });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers['content-type']).toBe('image/png');

    for (const summary of tickets.filter((ticket) => ticket.status === 'IN_REVIEW')) {
      const submitted = await detail(summary.id);
      const done = submitted.workflows.flatMap((wf) => wf.steps).map((s) => s.status);
      expect(done.every((s) => s === 'COMPLETED' || s === 'SKIPPED')).toBe(true);
      expect(submitted.events.at(-1)?.type).toBe('SUBMITTED');
    }

    for (const summary of tickets.filter((ticket) => ticket.status === 'CLOSED')) {
      const closed = await detail(summary.id);
      expect(closed.review?.decision).toBe('APPROVE');
      const installed = await t.ok(routes.devices.list, adminToken, {
        query: { q: closed.devices[0]!.identifier },
      });
      expect(installed.items[0]?.status).toBe('INSTALLED');
    }
  });

  it('lets the in-progress job continue: defaults pass, the demo controls do the rest', async () => {
    const tech1 = await technician('9000000001');
    const summary = oneWith({ status: 'IN_PROGRESS', plan: 'FUEL_SENSOR' });
    const imei = (await detail(summary.id)).devices[0]!.identifier;

    await step(t, tech1, summary.id, 'GPS', 'CONNECTIVITY');
    await step(t, tech1, summary.id, 'GPS', 'POWER_1');
    await sim(t, imei, { ignition: true });
    await step(t, tech1, summary.id, 'GPS', 'POWER_2');
    const located = await step(t, tech1, summary.id, 'GPS', 'LOCATION', { phone: CHENNAI });
    expect(stepStatuses(located, 'GPS').slice(-2)).toEqual(['SKIPPED', 'AVAILABLE']);
  });

  it('has a stale service ticket whose device is offline until the demo controls revive it', async () => {
    const tech1 = await technician('9000000001');
    const stale = oneWith({ type: 'SERVICE', status: 'ASSIGNED', plan: 'NON_AIS' });
    const ageDays = (t.clock.now().getTime() - new Date(stale.createdAt).getTime()) / 86_400_000;
    expect(ageDays).toBeGreaterThan(30);

    const health = await t.ok(routes.tickets.deviceHealth, tech1.token, {
      params: { id: stale.id },
    });
    expect(health.online).toBe(false);
    const revived = await sim(t, health.identifier, { online: true });
    expect(revived).toMatchObject({ online: true, ignition: false });
  });

  it('approving the seeded replacement job marks the old device faulty', async () => {
    const replacement = oneWith({ type: 'SERVICE', status: 'IN_REVIEW' });
    const before = await detail(replacement.id);
    await t.ok(routes.tickets.review, adminToken, {
      params: { id: replacement.id },
      body: { decision: 'APPROVE' },
    });
    const old = await t.ok(routes.devices.list, adminToken, {
      query: { q: before.existingDeviceIdentifier ?? '' },
    });
    expect(old.items[0]?.status).toBe('FAULTY');
  });

  it('seeds only an empty database, and reset starts the ticket numbers over', async () => {
    expect(await seedIfEmpty(t.ctx)).toBeNull();
    await wipeDatabase(t.ctx.db);
    expect(await isDatabaseEmpty(t.ctx.db)).toBe(true);
    const summary = await seedIfEmpty({ ...t.ctx });
    expect(summary).toMatchObject({ users: 7, tickets: 18 });
    const again = await t.ok(routes.tickets.list, await staffToken('admin@example.com'), {
      query: { pageSize: 1, sort: 'asc' },
    });
    expect(again.items[0]?.id).toBe(1_000_001);
    expect(again.total).toBe(18);
  });
});
