import { type CreateSaleBody, routes } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import { createWorld, type World } from './helpers/world';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('subscription users', () => {
  let t: TestApp;
  let w: World;
  let phone = 0;

  const newCustomer = (name: string): NonNullable<CreateSaleBody['customer']> => {
    phone += 1;
    return {
      name,
      phone: `66${String(phone).padStart(8, '0')}`,
      city: 'Chennai',
      state: 'Tamil Nadu',
    };
  };

  /** A customer with one software plan of `maxUsers` users, valid for `validityDays`. */
  async function customerWithPlan(name: string, maxUsers: number, validityDays = 365) {
    const plan = await t.ok(routes.plans.create, w.admin.token, {
      body: { name: `${name} plan`, kind: 'SOFTWARE', price: 1000, validityDays, maxUsers },
    });
    const sale = await t.ok(routes.sales.create, w.sales.token, {
      body: {
        customer: newCustomer(name),
        planId: plan.id,
        payment: { mode: 'UPI', status: 'PAID' },
      },
    });
    return sale.customerId;
  }

  const addUser = (customerId: string, email: string, extra: Record<string, unknown> = {}) =>
    t.send(routes.customerUsers.create, w.admin.token, {
      body: { customerId, email, fullName: 'Test Person', role: 'EXECUTIVE', ...extra },
    });

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  it('adds users up to the plan limit, and frees a seat on deactivation', async () => {
    const customerId = await customerWithPlan('Velan Transports', 2);
    const first = await t.ok(routes.customerUsers.create, w.admin.token, {
      body: {
        customerId,
        email: ' Akash@Velan.Example ',
        fullName: 'Akash',
        role: 'ADMIN',
        phone: '+91 98765 43210',
      },
    });
    expect(first).toMatchObject({
      customerName: 'Velan Transports',
      email: 'akash@velan.example',
      phone: '9876543210',
      role: 'ADMIN',
      active: true,
      seats: { allowed: 2, used: 1 },
    });
    expect((await addUser(customerId, 'two@velan.example')).status).toBe(200);

    const full = await t.fail(routes.customerUsers.create, w.admin.token, {
      body: { customerId, email: 'three@velan.example', fullName: 'Three', role: 'MANAGER' },
    });
    expect(full.details.fieldErrors).toEqual({
      customerId: [expect.stringContaining('already has 2 of 2 active users')],
    });
    // An inactive user takes no seat, so they can always be added.
    const parked = await t.ok(routes.customerUsers.create, w.admin.token, {
      body: {
        customerId,
        email: 'three@velan.example',
        fullName: 'Three',
        role: 'MANAGER',
        active: false,
      },
    });

    await t.ok(routes.customerUsers.update, w.admin.token, {
      params: { id: first.id },
      body: { active: false },
    });
    const back = await t.ok(routes.customerUsers.update, w.admin.token, {
      params: { id: parked.id },
      body: { active: true, role: 'ACCOUNTANT' },
    });
    expect(back).toMatchObject({
      active: true,
      role: 'ACCOUNTANT',
      seats: { allowed: 2, used: 2 },
    });

    const reactivate = await t.fail(routes.customerUsers.update, w.admin.token, {
      params: { id: first.id },
      body: { active: true },
    });
    expect(reactivate.details.fieldErrors).toHaveProperty('customerId');

    const seats = await t.ok(routes.customerUsers.seats, w.admin.token, {
      params: { id: customerId },
    });
    expect(seats).toMatchObject({
      allowed: 2,
      used: 2,
      plans: [{ name: 'Velan Transports plan', maxUsers: 2, endsOn: '2027-06-16' }],
    });
  });

  it('needs an active software plan, and stops counting it once it expires', async () => {
    const sale = await t.ok(routes.sales.create, w.sales.token, {
      body: {
        customer: newCustomer('No Plan Logistics'),
        planId: (
          await t.ok(routes.plans.create, w.admin.token, {
            body: {
              name: 'Tracker only',
              kind: 'DEVICE',
              hardware: 'AIS',
              price: 1,
              validityDays: 30,
            },
          })
        ).id,
        vehicles: [{ vehicleNumber: 'TN22XY9876' }],
        appointmentFrom: '2026-06-18',
        appointmentTo: '2026-06-18',
        payment: { mode: 'CASH', status: 'PENDING' },
      },
    });
    const none = await t.fail(routes.customerUsers.create, w.admin.token, {
      body: {
        customerId: sale.customerId,
        email: 'x@nop.example',
        fullName: 'Xavier',
        role: 'ADMIN',
      },
    });
    expect(none.details.fieldErrors).toEqual({
      customerId: [expect.stringContaining('has no active software plan')],
    });

    const shortLived = await customerWithPlan('Monthly Movers', 3, 30);
    expect((await addUser(shortLived, 'a@movers.example')).status).toBe(200);
    t.clock.advance(31 * DAY_MS);
    const seats = await t.ok(routes.customerUsers.seats, w.admin.token, {
      params: { id: shortLived },
    });
    expect(seats).toMatchObject({ allowed: 0, used: 1, plans: [] });
    t.clock.advance(-31 * DAY_MS);
  });

  it('refuses a duplicate email and lists with filters', async () => {
    const customerId = await customerWithPlan('SM Transports', 5);
    await t.ok(routes.customerUsers.create, w.admin.token, {
      body: { customerId, email: 'vinith@sm.example', fullName: 'Vinith', role: 'ADMIN' },
    });
    const clash = await t.fail(routes.customerUsers.create, w.admin.token, {
      body: { customerId, email: 'VINITH@sm.example', fullName: 'Other', role: 'EXECUTIVE' },
    });
    expect(clash.details.fieldErrors).toEqual({ email: ['A user with this email already exists'] });

    const found = await t.ok(routes.customerUsers.list, w.admin.token, {
      query: { q: 'sm trans' },
    });
    expect(found.items.map((u) => u.email)).toEqual(['vinith@sm.example']);
    const admins = await t.ok(routes.customerUsers.list, w.admin.token, {
      query: { customerId, role: 'EXECUTIVE' },
    });
    expect(admins.total).toBe(0);
    const inactive = await t.ok(routes.customerUsers.list, w.admin.token, {
      query: { status: 'INACTIVE' },
    });
    expect(inactive.items.every((u) => !u.active)).toBe(true);
    expect(inactive.counts.inactive).toBe(inactive.total);
  });

  it('is for the admin only', async () => {
    expect((await t.fail(routes.customerUsers.list, w.sales.token)).code).toBe('FORBIDDEN');
  });
});
