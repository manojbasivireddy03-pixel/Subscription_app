import { type RealtimeEvent, routes } from '@fsm/contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import { raiseAndAccept, step } from './helpers/flows';
import { addDevice, createWorld, nextIdentifier, type Person, type World } from './helpers/world';

describe('inventory', () => {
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

  const claim = (tech: Person, identifier: string) => ({
    ok: () => t.ok(routes.me.claimDevice, tech.token, { body: { identifier } }),
    fail: () => t.fail(routes.me.claimDevice, tech.token, { body: { identifier } }),
  });
  const held = (tech: Person) =>
    t.ok(routes.me.inventory, tech.token, { query: { bucket: 'held' } });
  const lost = (tech: Person) =>
    t.ok(routes.me.inventory, tech.token, { query: { bucket: 'lost' } });

  describe('my inventory', () => {
    it('lists held devices with tab totals and per-type counts', async () => {
      await addDevice(t, { type: 'AIS', holder: w.techA });
      await addDevice(t, { type: 'AIS', holder: w.techA });
      await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
      await addDevice(t, { type: 'DASHCAM', holder: w.techA, status: 'LOST' });
      await addDevice(t, { type: 'RELAY', holder: w.techB });
      await addDevice(t, { type: 'NON_AIS' });

      const inventory = await held(w.techA);
      expect(inventory.items.map((d) => d.type)).toEqual(['AIS', 'AIS', 'FUEL_SENSOR']);
      expect(inventory.items[0]).toMatchObject({
        status: 'WITH_TECHNICIAN',
        holderId: w.techA.id,
        holderName: 'Tech A',
      });
      expect(inventory.totals).toEqual({ held: 3, lost: 1 });
      expect(inventory.byType).toEqual({
        AIS: 2,
        NON_AIS: 0,
        AIS_4G: 0,
        FUEL_SENSOR: 1,
        DASHCAM: 0,
        RELAY: 0,
      });

      const onlyAis = await t.ok(routes.me.inventory, w.techA.token, { query: { type: 'AIS' } });
      expect(onlyAis.items).toHaveLength(2);
      // Chip counts describe the whole bucket, whatever filter is applied.
      expect(onlyAis.byType.FUEL_SENSOR).toBe(1);

      const lostTab = await lost(w.techA);
      expect(lostTab.items.map((d) => d.type)).toEqual(['DASHCAM']);
      expect(lostTab.byType.DASHCAM).toBe(1);
      expect(lostTab.totals).toEqual({ held: 3, lost: 1 });
    });
  });

  describe('claiming a device', () => {
    it('moves a device from warehouse stock into my inventory', async () => {
      const device = await addDevice(t, { type: 'AIS_4G' });
      const received: RealtimeEvent[] = [];
      const stop = t.ctx.bus.subscribe({ userId: w.techA.id, role: 'TECHNICIAN' }, (e) =>
        received.push(e),
      );

      // Typed with spaces, the way an IMEI is printed on the box.
      const spaced = device.identifier.replace(/(\d{5})/g, '$1 ').trim();
      const claimed = await claim(w.techA, spaced).ok();
      stop();

      expect(claimed).toMatchObject({
        identifier: device.identifier,
        status: 'WITH_TECHNICIAN',
        holderId: w.techA.id,
        holderName: 'Tech A',
      });
      expect(received).toEqual([{ type: 'inventory.changed' }]);
      expect((await held(w.techA)).totals.held).toBe(1);
    });

    it('returns the device unchanged when it is already mine', async () => {
      const device = await addDevice(t, { type: 'AIS', holder: w.techA });
      const again = await claim(w.techA, device.identifier).ok();
      expect(again).toMatchObject({ id: device.id, status: 'WITH_TECHNICIAN' });
      expect(again.updatedAt).toBe(device.updatedAt.toISOString());
    });

    it('answers DEVICE_NOT_FOUND for an identifier inventory does not know', async () => {
      expect(await claim(w.techA, nextIdentifier('AIS')).fail()).toMatchObject({
        status: 404,
        code: 'DEVICE_NOT_FOUND',
      });
    });

    it('answers DEVICE_UNAVAILABLE for anything held, installed, lost or faulty', async () => {
      const others = await addDevice(t, { type: 'AIS', holder: w.techB });
      const installed = await addDevice(t, {
        type: 'AIS',
        status: 'INSTALLED',
        vehicleNumber: 'TN01ZZ0001',
      });
      const myLost = await addDevice(t, { type: 'AIS', holder: w.techA, status: 'LOST' });
      const faulty = await addDevice(t, { type: 'AIS', status: 'FAULTY' });

      for (const device of [others, installed, myLost, faulty]) {
        const failure = await claim(w.techA, device.identifier).fail();
        expect(failure, device.status).toMatchObject({ status: 409, code: 'DEVICE_UNAVAILABLE' });
      }
      expect((await claim(w.techA, installed.identifier).fail()).message).toContain('TN01ZZ0001');
    });

    it('gives a device to only one of two technicians who scan it together', async () => {
      const device = await addDevice(t, { type: 'AIS' });
      const body = { identifier: device.identifier };
      const results = await Promise.all([
        t.send(routes.me.claimDevice, w.techA.token, { body }),
        t.send(routes.me.claimDevice, w.techB.token, { body }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });
  });

  describe('lost and found', () => {
    it('moves a held device to Lost and back', async () => {
      const device = await addDevice(t, { type: 'NON_AIS', holder: w.techA });
      const params = { id: device.id };

      const reported = await t.ok(routes.me.reportLost, w.techA.token, { params });
      expect(reported).toMatchObject({ status: 'LOST', holderId: w.techA.id });
      expect((await held(w.techA)).totals).toEqual({ held: 0, lost: 1 });
      expect((await t.fail(routes.me.reportLost, w.techA.token, { params })).code).toBe(
        'DEVICE_NOT_IN_INVENTORY',
      );

      const found = await t.ok(routes.me.reportFound, w.techA.token, { params });
      expect(found.status).toBe('WITH_TECHNICIAN');
      expect((await lost(w.techA)).totals).toEqual({ held: 1, lost: 0 });
      // Reporting found twice is harmless.
      expect((await t.ok(routes.me.reportFound, w.techA.token, { params })).status).toBe(
        'WITH_TECHNICIAN',
      );
    });

    it("does not touch another technician's device or an unknown one", async () => {
      const device = await addDevice(t, { type: 'NON_AIS', holder: w.techB });
      const params = { id: device.id };
      expect(await t.fail(routes.me.reportLost, w.techA.token, { params })).toMatchObject({
        status: 409,
        code: 'DEVICE_NOT_IN_INVENTORY',
      });
      expect((await t.fail(routes.me.reportFound, w.techA.token, { params })).code).toBe(
        'DEVICE_NOT_IN_INVENTORY',
      );
      for (const id of ['not-a-uuid', '00000000-0000-4000-8000-000000000000']) {
        const failure = await t.fail(routes.me.reportLost, w.techA.token, { params: { id } });
        expect(failure).toMatchObject({ status: 404, code: 'DEVICE_NOT_FOUND' });
      }
    });

    it('will not mark a device lost while it is fitted on a running ticket', async () => {
      const device = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'TRUCK',
        batteryVoltage: '24V',
      });
      await step(t, w.techA, ticket.id, 'GPS', 'IMEI', { imei: device.identifier });

      const failure = await t.fail(routes.me.reportLost, w.techA.token, {
        params: { id: device.id },
      });
      expect(failure).toMatchObject({ status: 409, code: 'DEVICE_UNAVAILABLE' });
      expect(failure.message).toContain(String(ticket.id));
    });
  });

  describe('console: device stock', () => {
    it('filters and pages the device list', async () => {
      for (let i = 0; i < 4; i += 1) await addDevice(t, { type: 'AIS', holder: w.techA });
      const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techB });
      await addDevice(t, { type: 'RELAY' });

      const everything = await t.ok(routes.devices.list, w.admin.token);
      expect(everything.total).toBe(6);

      const page = await t.ok(routes.devices.list, w.admin.token, {
        query: { type: 'AIS', pageSize: 3, page: 2 },
      });
      expect(page.total).toBe(4);
      expect(page.items).toHaveLength(1);

      const byHolder = await t.ok(routes.devices.list, w.admin.token, {
        query: { holderId: w.techB.id },
      });
      expect(byHolder.items.map((d) => d.identifier)).toEqual([sensor.identifier]);
      expect(byHolder.items[0]?.holderName).toBe('Tech B');

      const bySearch = await t.ok(routes.devices.list, w.admin.token, {
        query: { q: sensor.identifier.slice(0, 6).toLowerCase() },
      });
      expect(bySearch.items.map((d) => d.identifier)).toContain(sensor.identifier);

      const badHolder = await t.fail(routes.devices.list, w.admin.token, {
        query: { holderId: 'someone' },
      });
      expect(badHolder.code).toBe('VALIDATION_ERROR');
    });

    it('issues a device to a technician, moves it to another, and returns it to stock', async () => {
      const device = await addDevice(t, { type: 'AIS' });
      const params = { id: device.id };
      const assign = (technicianId: string | null) =>
        t.ok(routes.devices.assign, w.admin.token, { params, body: { technicianId } });

      const issued = await assign(w.techA.id);
      expect(issued).toMatchObject({
        status: 'WITH_TECHNICIAN',
        holderId: w.techA.id,
        holderName: 'Tech A',
      });
      expect((await held(w.techA)).totals.held).toBe(1);

      const moved = await assign(w.techB.id);
      expect(moved.holderId).toBe(w.techB.id);
      expect((await held(w.techA)).totals.held).toBe(0);
      expect((await held(w.techB)).totals.held).toBe(1);

      const returned = await assign(null);
      expect(returned).toMatchObject({ status: 'IN_STOCK', holderId: null, holderName: null });
      expect((await held(w.techB)).totals.held).toBe(0);
    });

    it('refuses to move an installed device, to issue to a non-technician, or for non-admins', async () => {
      const installed = await addDevice(t, {
        type: 'AIS',
        status: 'INSTALLED',
        vehicleNumber: 'TN01ZZ0002',
      });
      const inStock = await addDevice(t, { type: 'AIS' });

      const onVehicle = await t.fail(routes.devices.assign, w.admin.token, {
        params: { id: installed.id },
        body: { technicianId: w.techA.id },
      });
      expect(onVehicle).toMatchObject({ status: 409, code: 'DEVICE_UNAVAILABLE' });

      const toStaff = await t.fail(routes.devices.assign, w.admin.token, {
        params: { id: inStock.id },
        body: { technicianId: w.sales.id },
      });
      expect(toStaff.code).toBe('VALIDATION_ERROR');

      const bySales = await t.fail(routes.devices.assign, w.sales.token, {
        params: { id: inStock.id },
        body: { technicianId: w.techA.id },
      });
      expect(bySales.code).toBe('FORBIDDEN');

      const unknown = await t.fail(routes.devices.assign, w.admin.token, {
        params: { id: 'nope' },
        body: { technicianId: null },
      });
      expect(unknown.code).toBe('DEVICE_NOT_FOUND');
    });
  });
});
