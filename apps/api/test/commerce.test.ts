import { type CreateSaleBody, routes, type SubscriptionPlan } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import { accept, approve, completeGpsWorkflow, submit } from './helpers/flows';
import { addDevice, createWorld, nextVehicleNumber, type World } from './helpers/world';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('plans, sales and subscriptions', () => {
  let t: TestApp;
  let w: World;
  let yearly: SubscriptionPlan;
  let phoneCounter = 0;

  /** A fresh customer phone number, apart from the technicians' 98... range. */
  const nextCustomerPhone = () => {
    phoneCounter += 1;
    return `77${String(phoneCounter).padStart(8, '0')}`;
  };

  const saleBody = (overrides: Partial<CreateSaleBody> = {}): CreateSaleBody => ({
    customer: {
      name: 'Murugan Transports',
      companyName: 'Murugan Logistics Pvt Ltd',
      phone: nextCustomerPhone(),
      email: 'accounts@murugan.example',
      gstNumber: '33AAACM1234F1Z5',
      city: 'Chennai',
      state: 'Tamil Nadu',
      streetAddress: '12 Port Road, Royapuram',
      pincode: '600013',
    },
    planId: yearly.id,
    vehicles: [{ vehicleNumber: nextVehicleNumber() }],
    appointmentFrom: '2026-06-18',
    appointmentTo: '2026-06-19',
    payment: { mode: 'UPI', status: 'PAID', reference: 'UPI-REF-1' },
    ...overrides,
  });

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
    yearly = await t.ok(routes.plans.create, w.admin.token, {
      body: {
        name: 'AIS-140 Yearly',
        kind: 'DEVICE',
        hardware: 'AIS',
        validityDays: 365,
        price: 4500,
        installationCharge: 500,
        description: 'Government-mandated AIS-140 tracker with one year of tracking',
      },
    });
  });
  afterAll(() => t.close());

  describe('plans', () => {
    it('lets the admin add a device plan; a blank renewal price means the plan price', () => {
      expect(yearly).toMatchObject({
        name: 'AIS-140 Yearly',
        kind: 'DEVICE',
        hardware: 'AIS',
        validityDays: 365,
        lifetime: false,
        price: 4500,
        installationCharge: 500,
        renewalPrice: null,
        maxUsers: null,
        active: true,
        subscriptionCount: 0,
      });
    });

    it('refuses a duplicate name, whatever its case', async () => {
      const failure = await t.fail(routes.plans.create, w.admin.token, {
        body: {
          name: 'ais-140 yearly',
          kind: 'DEVICE',
          hardware: 'AIS',
          validityDays: 180,
          price: 1,
        },
      });
      expect(failure.code).toBe('VALIDATION_ERROR');
      expect(failure.details.fieldErrors).toMatchObject({
        name: [expect.stringContaining('already exists')],
      });
    });

    it('lets sales read plans but not change them', async () => {
      const { items } = await t.ok(routes.plans.list, w.sales.token);
      expect(items.map((p) => p.name)).toContain('AIS-140 Yearly');
      const failure = await t.fail(routes.plans.create, w.sales.token, {
        body: { name: 'Sneaky', kind: 'DEVICE', hardware: 'AIS', validityDays: 30, price: 1 },
      });
      expect(failure.code).toBe('FORBIDDEN');
    });

    it('hides a deactivated plan from the plans that can be sold, and refuses to sell it', async () => {
      const plan = await t.ok(routes.plans.create, w.admin.token, {
        body: {
          name: 'Dashcam Half-yearly',
          kind: 'DEVICE',
          hardware: 'DASHCAM',
          validityDays: 182,
          price: 3000,
        },
      });
      const off = await t.ok(routes.plans.update, w.admin.token, {
        params: { id: plan.id },
        body: { active: false, renewalPrice: 2800 },
      });
      expect(off).toMatchObject({ active: false, renewalPrice: 2800 });

      const sellable = await t.ok(routes.plans.list, w.sales.token, {
        query: { activeOnly: 'true' },
      });
      expect(sellable.items.map((p) => p.id)).not.toContain(plan.id);

      const failure = await t.fail(routes.sales.create, w.sales.token, {
        body: saleBody({ planId: plan.id }),
      });
      expect(failure.details.fieldErrors).toMatchObject({
        planId: ['This plan is no longer sold'],
      });
    });

    it('needs what each kind of plan is about, and keeps only the fields of its kind', async () => {
      const device = await t.fail(routes.plans.create, w.admin.token, {
        body: { name: 'No hardware', kind: 'DEVICE', price: 100 },
      });
      expect(device.details.fieldErrors).toMatchObject({
        hardware: ['Choose the hardware this plan fits'],
        validityDays: ['Enter how many days the plan lasts'],
      });
      const software = await t.fail(routes.plans.create, w.admin.token, {
        body: { name: 'No users', kind: 'SOFTWARE', price: 100, lifetime: true },
      });
      expect(software.details.fieldErrors).toEqual({
        maxUsers: ['Enter how many users can sign in'],
      });

      const erp = await t.ok(routes.plans.create, w.admin.token, {
        body: {
          name: 'ERP Software',
          kind: 'SOFTWARE',
          price: 65000,
          validityDays: 365,
          maxUsers: 5,
          ewayFetchLimitPerTruck: 200,
          ewayRenewalPeriod: 'MONTHLY',
          gstFilingsQuota: 5,
          hardware: 'AIS',
          installationCharge: 900,
        },
      });
      expect(erp).toMatchObject({
        kind: 'SOFTWARE',
        maxUsers: 5,
        ewayFetchLimitPerTruck: 200,
        ewayRenewalPeriod: 'MONTHLY',
        gstFilingsQuota: 5,
        hardware: null,
        installationCharge: 0,
      });

      // Switching the toggle off a lifetime plan needs a validity again.
      const forever = await t.ok(routes.plans.create, w.admin.token, {
        body: {
          name: 'ERP Lifetime',
          kind: 'SOFTWARE',
          price: 150000,
          lifetime: true,
          maxUsers: 10,
          validityDays: 30,
        },
      });
      expect(forever).toMatchObject({ lifetime: true, validityDays: null });
      const limited = await t.fail(routes.plans.update, w.admin.token, {
        params: { id: forever.id },
        body: { lifetime: false },
      });
      expect(limited.details.fieldErrors).toHaveProperty('validityDays');
    });
  });

  describe('a sale', () => {
    it('creates the customer, one installation ticket and one pending subscription per vehicle', async () => {
      const vehicles = [nextVehicleNumber(), nextVehicleNumber()];
      const body = saleBody({
        vehicles: vehicles.map((vehicleNumber) => ({ vehicleNumber, relayInstallation: true })),
      });
      const sale = await t.ok(routes.sales.create, w.sales.token, { body });

      expect(sale).toMatchObject({
        id: 50_001,
        customerName: 'Murugan Transports (Murugan Logistics Pvt Ltd)',
        planName: 'AIS-140 Yearly',
        vehicleCount: 2,
        totalAmount: 2 * (4500 + 500),
        paymentMode: 'UPI',
        paymentStatus: 'PAID',
        paymentReference: 'UPI-REF-1',
        soldByName: w.sales.name,
        customer: { gstNumber: '33AAACM1234F1Z5', pincode: '600013', city: 'Chennai' },
      });
      expect(sale.subscriptions.map((s) => [s.vehicleNumber, s.status, s.price])).toEqual(
        vehicles.map((v) => [v, 'PENDING_INSTALL', 5000]),
      );

      for (const subscription of sale.subscriptions) {
        const ticket = await t.ok(routes.tickets.get, w.sales.token, {
          params: { id: subscription.ticketId! },
        });
        // Waits for an admin to choose a technician; nobody is offered it yet.
        expect(ticket).toMatchObject({
          type: 'INSTALLATION',
          plan: 'AIS',
          status: 'PENDING_DISPATCH',
          dispatchMode: null,
          saleId: sale.id,
          vehicleNumber: subscription.vehicleNumber,
          foName: 'Murugan Transports',
          city: 'Chennai',
          streetAddress: '12 Port Road, Royapuram',
          relayInstallation: true,
        });
      }

      expect((await t.ok(routes.me.offers, w.techA.token)).items).toEqual([]);
      const { items: alerts } = await t.ok(routes.notifications.list, w.admin.token);
      expect(alerts[0]).toMatchObject({ kind: 'SALE_CREATED', saleId: sale.id, readAt: null });
      expect(alerts[0]?.title).toBe(`New sale ${sale.id}: ${vehicles.length} vehicles to install`);
      // The salesperson is not the one who dispatches, so they are not alerted.
      expect((await t.ok(routes.notifications.list, w.sales.token)).unread).toBe(0);
      const raised = await t.ok(routes.tickets.list, w.sales.token, {
        query: { saleId: sale.id, status: 'PENDING_DISPATCH' },
      });
      expect(raised.total).toBe(vehicles.length);

      // The customer can be picked for the next sale.
      const found = await t.ok(routes.customers.list, w.sales.token, { query: { q: 'murugan' } });
      expect(found.items.map((c) => c.id)).toContain(sale.customerId);
    });

    it('sells to an existing customer at another site', async () => {
      const first = await t.ok(routes.sales.create, w.sales.token, { body: saleBody() });
      const again = await t.ok(routes.sales.create, w.admin.token, {
        body: {
          ...saleBody(),
          customer: undefined,
          customerId: first.customerId,
          site: { city: 'Bengaluru', state: 'Karnataka', streetAddress: 'Depot 4' },
          payment: { mode: 'CASH', status: 'PENDING' },
        },
      });
      expect(again.customerId).toBe(first.customerId);
      const ticket = await t.ok(routes.tickets.get, w.admin.token, {
        params: { id: again.subscriptions[0]!.ticketId! },
      });
      expect(ticket).toMatchObject({ city: 'Bengaluru', streetAddress: 'Depot 4' });
    });

    it('refuses a new customer whose phone is already on file', async () => {
      const first = await t.ok(routes.sales.create, w.sales.token, { body: saleBody() });
      const body = saleBody();
      const failure = await t.fail(routes.sales.create, w.sales.token, {
        body: { ...body, customer: { ...body.customer!, phone: first.customerPhone } },
      });
      expect(failure.details.fieldErrors).toMatchObject({
        'customer.phone': [expect.stringContaining('already exists')],
      });
    });

    it('needs exactly one of an existing or a new customer, and no vehicle twice', async () => {
      const both = await t.fail(routes.sales.create, w.sales.token, {
        body: { ...saleBody(), customerId: '00000000-0000-0000-0000-000000000000' },
      });
      expect(both.details.fieldErrors).toHaveProperty('customer');

      const plate = nextVehicleNumber();
      const twice = await t.fail(routes.sales.create, w.sales.token, {
        body: saleBody({ vehicles: [{ vehicleNumber: plate }, { vehicleNumber: plate }] }),
      });
      expect(twice.details.fieldErrors).toHaveProperty(['vehicles.1.vehicleNumber']);
    });

    it('refuses a vehicle that already has a subscription waiting for installation', async () => {
      const plate = nextVehicleNumber();
      await t.ok(routes.sales.create, w.sales.token, {
        body: saleBody({ vehicles: [{ vehicleNumber: plate }] }),
      });
      const failure = await t.fail(routes.sales.create, w.sales.token, {
        body: saleBody({
          vehicles: [{ vehicleNumber: nextVehicleNumber() }, { vehicleNumber: plate }],
        }),
      });
      expect(failure.details.fieldErrors).toMatchObject({
        'vehicles.1.vehicleNumber': [expect.stringContaining('waiting for installation')],
      });
    });

    it('of a device plan needs vehicles and a visit', async () => {
      const failure = await t.fail(routes.sales.create, w.sales.token, {
        body: saleBody({ vehicles: [] }),
      });
      expect(failure.details.fieldErrors).toEqual({ vehicles: ['Add at least one vehicle'] });
    });

    it('of a software plan starts at once, with no vehicle and no ticket', async () => {
      const plan = await t.ok(routes.plans.create, w.admin.token, {
        body: {
          name: 'GST Starter',
          kind: 'SOFTWARE',
          price: 999,
          validityDays: 30,
          maxUsers: 2,
          gstFilingsQuota: 3,
        },
      });
      const sale = await t.ok(routes.sales.create, w.sales.token, {
        body: {
          ...saleBody(),
          planId: plan.id,
          vehicles: [],
          appointmentFrom: undefined,
          appointmentTo: undefined,
        },
      });
      expect(sale).toMatchObject({ totalAmount: 999, vehicleCount: 1 });
      expect(sale.subscriptions).toEqual([
        expect.objectContaining({
          planKind: 'SOFTWARE',
          hardware: null,
          vehicleNumber: null,
          ticketId: null,
          status: 'ACTIVE',
          startsOn: '2026-06-17',
          endsOn: '2026-07-16',
          daysLeft: 29,
        }),
      ]);
    });

    it('of a lifetime plan never expires', async () => {
      const plan = await t.ok(routes.plans.create, w.admin.token, {
        body: { name: 'ERP Forever', kind: 'SOFTWARE', price: 50000, lifetime: true, maxUsers: 3 },
      });
      const sale = await t.ok(routes.sales.create, w.sales.token, {
        body: { ...saleBody(), planId: plan.id, vehicles: [] },
      });
      expect(sale.subscriptions[0]).toMatchObject({
        status: 'ACTIVE',
        endsOn: null,
        daysLeft: null,
      });
      t.clock.advance(4000 * DAY_MS);
      const after = await t.ok(routes.sales.get, w.sales.token, { params: { id: sale.id } });
      expect(after.subscriptions[0]!.status).toBe('ACTIVE');
      t.clock.advance(-4000 * DAY_MS);
    });

    it('records a later payment', async () => {
      const sale = await t.ok(routes.sales.create, w.sales.token, {
        body: saleBody({ payment: { mode: 'CHEQUE', status: 'PENDING' } }),
      });
      const paid = await t.ok(routes.sales.updatePayment, w.sales.token, {
        params: { id: sale.id },
        body: { status: 'PAID', reference: 'CHQ 004512' },
      });
      expect(paid).toMatchObject({
        paymentMode: 'CHEQUE',
        paymentStatus: 'PAID',
        paymentReference: 'CHQ 004512',
      });
      const pending = await t.ok(routes.sales.list, w.admin.token, {
        query: { paymentStatus: 'PENDING' },
      });
      expect(pending.items.map((s) => s.id)).not.toContain(sale.id);
    });
  });

  describe('subscription lifecycle', () => {
    it('starts on approval, counts down, and expires after its last day', async () => {
      const sale = await t.ok(routes.sales.create, w.sales.token, { body: saleBody() });
      const subscription = sale.subscriptions[0]!;
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      await t.ok(routes.tickets.assign, w.admin.token, {
        params: { id: subscription.ticketId! },
        body: { technicianId: w.techA.id },
      });
      const ticket = await accept(t, w.techA, subscription.ticketId!);
      await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
      await submit(t, w.techA, ticket.id);
      await approve(t, w, ticket.id);
      // The salesperson hears that the vehicle they sold is now running.
      const { items: salesAlerts } = await t.ok(routes.notifications.list, w.sales.token);
      expect(salesAlerts.map((n) => n.kind)).toEqual(['INSTALLATION_DONE']);
      expect(salesAlerts[0]).toMatchObject({ saleId: sale.id, ticketId: ticket.id });

      const find = async (query: Record<string, unknown> = {}) =>
        (
          await t.ok(routes.subscriptions.list, w.admin.token, {
            query: { q: subscription.vehicleNumber!, ...query },
          })
        ).items[0];

      // TEST_NOW is 17 June 2026 in India: twelve months of cover end on 16 June 2027.
      expect(await find()).toMatchObject({
        status: 'ACTIVE',
        startsOn: '2026-06-17',
        endsOn: '2027-06-16',
        daysLeft: 364,
        ticketStatus: 'CLOSED',
      });
      expect(await find({ expiringWithinDays: 30 })).toBeUndefined();

      t.clock.advance(340 * DAY_MS);
      expect(await find({ expiringWithinDays: 30 })).toMatchObject({ daysLeft: 24 });
      const { counts } = await t.ok(routes.subscriptions.list, w.admin.token);
      expect(counts.expiringSoon).toBeGreaterThanOrEqual(1);

      t.clock.advance(30 * DAY_MS);
      expect(await find()).toMatchObject({ status: 'EXPIRED', daysLeft: -6 });
      expect(await find({ status: 'EXPIRED' })).toBeDefined();
      expect(await find({ status: 'ACTIVE' })).toBeUndefined();

      // Once expired, the vehicle can be sold the plan again.
      await t.ok(routes.sales.create, w.sales.token, {
        body: saleBody({ vehicles: [{ vehicleNumber: subscription.vehicleNumber! }] }),
      });
      t.clock.advance(-370 * DAY_MS);
    });

    it('is cancelled with its installation ticket', async () => {
      const sale = await t.ok(routes.sales.create, w.sales.token, { body: saleBody() });
      const subscription = sale.subscriptions[0]!;
      await t.ok(routes.tickets.cancel, w.admin.token, {
        params: { id: subscription.ticketId! },
        body: { reason: 'Customer changed their mind' },
      });
      const after = await t.ok(routes.sales.get, w.sales.token, { params: { id: sale.id } });
      expect(after.subscriptions[0]).toMatchObject({
        status: 'CANCELLED',
        ticketStatus: 'CANCELLED',
        daysLeft: null,
      });
    });

    it('keeps the hardware of a plan that has been sold', async () => {
      const failure = await t.fail(routes.plans.update, w.admin.token, {
        params: { id: yearly.id },
        body: { hardware: 'AIS_4G' },
      });
      expect(failure.details.fieldErrors).toMatchObject({
        hardware: [expect.stringContaining('been sold')],
      });
      const { items } = await t.ok(routes.plans.list, w.admin.token);
      expect(items.find((p) => p.id === yearly.id)!.subscriptionCount).toBeGreaterThan(5);
    });

    it('is the admin’s list; sales cannot read it', async () => {
      const failure = await t.fail(routes.subscriptions.list, w.sales.token);
      expect(failure.code).toBe('FORBIDDEN');
    });
  });

  describe('software purchases and renewals', () => {
    let software: SubscriptionPlan;
    const buy = (overrides: Partial<CreateSaleBody> = {}) =>
      t.ok(routes.sales.create, w.admin.token, {
        body: {
          ...saleBody(),
          planId: software.id,
          vehicles: [],
          appointmentFrom: undefined,
          appointmentTo: undefined,
          ...overrides,
        },
      });

    beforeAll(async () => {
      software = await t.ok(routes.plans.create, w.admin.token, {
        body: {
          name: 'Fleet ERP Yearly',
          kind: 'SOFTWARE',
          price: 12000,
          validityDays: 365,
          maxUsers: 5,
        },
      });
    });

    it('takes a custom price, GST and a start date', async () => {
      const sale = await buy({ price: 10000, cgst: 900, sgst: 900, startsOn: '2026-07-01' });
      expect(sale).toMatchObject({
        totalAmount: 11800,
        cgstAmount: 900,
        sgstAmount: 900,
        // The customer's own GSTIN, as none was given for the bill.
        gstin: '33AAACM1234F1Z5',
      });
      expect(sale.subscriptions[0]).toMatchObject({
        price: 10000,
        startsOn: '2026-07-01',
        endsOn: '2027-06-30',
      });
    });

    it('refuses a custom price or start date on a device plan, and a far-off start', async () => {
      const device = await t.fail(routes.sales.create, w.sales.token, {
        body: saleBody({ price: 100, startsOn: '2026-06-20' }),
      });
      expect(device.details.fieldErrors).toHaveProperty('price');
      const far = await t.fail(routes.sales.create, w.admin.token, {
        body: { ...saleBody(), planId: software.id, vehicles: [], startsOn: '2028-01-01' },
      });
      expect(far.details.fieldErrors).toHaveProperty('startsOn');
    });

    it('counts and filters by plan kind', async () => {
      const list = await t.ok(routes.subscriptions.list, w.admin.token, {
        query: { kind: 'SOFTWARE' },
      });
      expect(list.items.every((s) => s.planKind === 'SOFTWARE')).toBe(true);
      expect(list.counts.pendingInstall).toBe(0);
      const byPlan = await t.ok(routes.subscriptions.list, w.admin.token, {
        query: { q: 'fleet erp' },
      });
      expect(byPlan.items.length).toBeGreaterThan(0);
    });

    it('extends from the end date, or from today once expired', async () => {
      const sale = await buy();
      const id = sale.subscriptions[0]!.id;
      const extended = await t.ok(routes.subscriptions.extend, w.admin.token, {
        params: { id },
        body: { days: 30 },
      });
      expect(extended.endsOn).toBe('2027-07-16');

      t.clock.advance(500 * DAY_MS); // 2027-10-30, long expired
      const list = await t.ok(routes.subscriptions.list, w.admin.token, {
        query: { status: 'EXPIRED', kind: 'SOFTWARE' },
      });
      expect(list.items.some((s) => s.id === id)).toBe(true);
      const renewed = await t.ok(routes.subscriptions.extend, w.admin.token, {
        params: { id },
        body: { days: 10 },
      });
      expect(renewed).toMatchObject({ status: 'ACTIVE', endsOn: '2027-11-08', daysLeft: 9 });
      t.clock.advance(-500 * DAY_MS);
    });

    it('turns into lifetime, which cannot be extended', async () => {
      const sale = await buy();
      const id = sale.subscriptions[0]!.id;
      const lifetime = await t.ok(routes.subscriptions.makeLifetime, w.admin.token, {
        params: { id },
      });
      expect(lifetime).toMatchObject({ status: 'ACTIVE', endsOn: null, daysLeft: null });
      const failure = await t.fail(routes.subscriptions.extend, w.admin.token, {
        params: { id },
        body: { days: 30 },
      });
      expect(failure.code).toBe('INVALID_STATE');
    });

    it('is cancelled with a reason, and then left alone', async () => {
      const sale = await buy();
      const id = sale.subscriptions[0]!.id;
      const missing = await t.fail(routes.subscriptions.cancel, w.admin.token, {
        params: { id },
        body: { reason: '' },
      });
      expect(missing.details.fieldErrors).toHaveProperty('reason');
      const cancelled = await t.ok(routes.subscriptions.cancel, w.admin.token, {
        params: { id },
        body: { reason: 'Customer moved to another vendor' },
      });
      expect(cancelled).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'Customer moved to another vendor',
      });
      const again = await t.fail(routes.subscriptions.makeLifetime, w.admin.token, {
        params: { id },
      });
      expect(again.code).toBe('INVALID_STATE');
    });

    it('sends a device subscription waiting for installation to its ticket', async () => {
      const sale = await t.ok(routes.sales.create, w.sales.token, { body: saleBody() });
      const failure = await t.fail(routes.subscriptions.cancel, w.admin.token, {
        params: { id: sale.subscriptions[0]!.id },
        body: { reason: 'Changed mind' },
      });
      expect(failure).toMatchObject({
        code: 'INVALID_STATE',
        message: expect.stringContaining('installation ticket'),
      });
    });

    it('leaves the actions to the admin', async () => {
      const sale = await buy();
      const failure = await t.fail(routes.subscriptions.extend, w.sales.token, {
        params: { id: sale.subscriptions[0]!.id },
        body: { days: 30 },
      });
      expect(failure.code).toBe('FORBIDDEN');
    });
  });
});
