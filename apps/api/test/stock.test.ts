import { type ItemModelBody, type MoveStockBody, routes } from '@fsm/contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import { addDevice, createWorld, nextIdentifier, type World } from './helpers/world';

describe('stock', () => {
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

  const createModel = (body: ItemModelBody) =>
    t.ok(routes.stock.createModel, w.admin.token, { body });
  const models = (q?: string) =>
    t.ok(routes.stock.models, w.admin.token, q ? { query: { q } } : undefined);
  const modelById = async (id: string) => (await models()).items.find((m) => m.id === id);

  describe('item models', () => {
    it('adds models, refuses a duplicate name and a device without its hardware type', async () => {
      const tracker = await createModel({
        name: 'AIS-140 4G tracker',
        kind: 'DEVICE',
        deviceType: 'AIS_4G',
      });
      expect(tracker).toMatchObject({
        kind: 'DEVICE',
        deviceType: 'AIS_4G',
        gstRate: 18,
        receipts: 0,
      });

      const wire = await createModel({
        name: '2-core wire',
        kind: 'ACCESSORY',
        deviceType: 'AIS',
        taxCode: '8544 49',
      });
      expect(wire).toMatchObject({ deviceType: null, taxCode: '854449' });

      const twice = await t.fail(routes.stock.createModel, w.admin.token, {
        body: { name: 'ais-140 4G TRACKER', kind: 'DEVICE', deviceType: 'AIS' },
      });
      expect(twice.details.fieldErrors).toHaveProperty('name');

      const noType = await t.fail(routes.stock.createModel, w.admin.token, {
        body: { name: 'Mystery box', kind: 'DEVICE' },
      });
      expect(noType.details.fieldErrors).toHaveProperty('deviceType');

      const bySales = await t.fail(routes.stock.models, w.sales.token);
      expect(bySales.code).toBe('FORBIDDEN');
    });

    it('renames a model and deletes it only while it has never received stock', async () => {
      const wire = await createModel({ name: 'Wire', kind: 'ACCESSORY' });
      const renamed = await t.ok(routes.stock.updateModel, w.admin.token, {
        params: { id: wire.id },
        body: { name: '2-core wire', gstRate: 12 },
      });
      expect(renamed).toMatchObject({ name: '2-core wire', gstRate: 12 });

      await t.ok(routes.stock.receive, w.admin.token, { body: { modelId: wire.id, quantity: 5 } });
      const inUse = await t.fail(routes.stock.deleteModel, w.admin.token, {
        params: { id: wire.id },
      });
      expect(inUse.code).toBe('INVALID_STATE');

      const spare = await createModel({ name: 'Spare', kind: 'OTHER' });
      await t.ok(routes.stock.deleteModel, w.admin.token, { params: { id: spare.id } });
      expect(await modelById(spare.id)).toBeUndefined();
    });
  });

  describe('receiving stock', () => {
    it('puts received devices into warehouse stock with the receipt and its prices', async () => {
      const model = await createModel({ name: 'AIS tracker', kind: 'DEVICE', deviceType: 'AIS' });
      const first = nextIdentifier('AIS');
      const second = nextIdentifier('AIS');
      const receipt = await t.ok(routes.stock.receive, w.admin.token, {
        body: {
          modelId: model.id,
          supplier: 'Volty Electronics',
          purchasePrice: 2400,
          sellingPrice: 4500,
          taxKind: 'HSN',
          taxCode: '85269190',
          gstRate: 18,
          units: [{ identifier: first, simNumber: '5755100000042' }, { identifier: second }],
        },
      });
      expect(receipt.quantity).toBe(2);

      const stock = await t.ok(routes.devices.list, w.admin.token, {
        query: { modelId: model.id },
      });
      expect(stock.total).toBe(2);
      expect(stock.items.find((d) => d.identifier === first)).toMatchObject({
        type: 'AIS',
        status: 'IN_STOCK',
        modelName: 'AIS tracker',
        receiptId: receipt.receiptId,
        simNumber: '5755100000042',
        refurbished: false,
      });

      const history = await t.ok(routes.stock.receipts, w.admin.token, {
        params: { id: model.id },
      });
      expect(history.items[0]).toMatchObject({
        quantity: 2,
        supplier: 'Volty Electronics',
        purchasePrice: 2400,
        sellingPrice: 4500,
        receivedBy: 'Admin Person',
      });

      expect((await modelById(model.id))?.counts).toMatchObject({ received: 2, inStock: 2 });
      expect((await models(first.slice(-6))).items.map((m) => m.id)).toEqual([model.id]);
    });

    it('refuses bad, repeated or already-known identifiers and records nothing', async () => {
      const model = await createModel({ name: 'Dashcam', kind: 'DEVICE', deviceType: 'DASHCAM' });
      const receive = (identifiers: string[]) =>
        t.fail(routes.stock.receive, w.admin.token, {
          body: { modelId: model.id, units: identifiers.map((identifier) => ({ identifier })) },
        });

      const serial = await receive(['ABC-123456']);
      expect(serial.details.fieldErrors).toHaveProperty('units.0.identifier');

      const imei = nextIdentifier('DASHCAM');
      const twice = await receive([imei, imei]);
      expect(twice.details.fieldErrors).toHaveProperty('units.1.identifier');

      const existing = await addDevice(t, { type: 'DASHCAM' });
      const known = await receive([nextIdentifier('DASHCAM'), existing.identifier]);
      expect(known.details.fieldErrors).toHaveProperty('units.1.identifier');

      const none = await receive([]);
      expect(none.details.fieldErrors).toHaveProperty('units');

      expect((await modelById(model.id))?.receipts).toBe(0);
    });
  });

  describe('counted items', () => {
    it('issues, marks defective and refurbishes, never more than there is', async () => {
      const sims = await createModel({ name: 'Data SIM', kind: 'SIM' });
      const id = sims.id;
      const noQuantity = await t.fail(routes.stock.receive, w.admin.token, {
        body: { modelId: id },
      });
      expect(noQuantity.details.fieldErrors).toHaveProperty('quantity');

      await t.ok(routes.stock.receive, w.admin.token, { body: { modelId: id, quantity: 10 } });
      const move = (body: MoveStockBody) =>
        t.ok(routes.stock.move, w.admin.token, { params: { id }, body });

      expect(
        (await move({ kind: 'ISSUE', quantity: 4, technicianId: w.techA.id })).counts,
      ).toMatchObject({
        inStock: 6,
        withTechnicians: 4,
      });
      expect((await move({ kind: 'DEFECTIVE', quantity: 2 })).counts).toMatchObject({
        inStock: 4,
        defective: 2,
      });
      expect((await move({ kind: 'REFURBISHED', quantity: 1 })).counts).toMatchObject({
        received: 10,
        inStock: 5,
        defective: 1,
        refurbished: 1,
      });

      const tooMany = await t.fail(routes.stock.move, w.admin.token, {
        params: { id },
        body: { kind: 'ISSUE', quantity: 6, technicianId: w.techA.id },
      });
      expect(tooMany.details.fieldErrors).toHaveProperty('quantity');
      const noTechnician = await t.fail(routes.stock.move, w.admin.token, {
        params: { id },
        body: { kind: 'ISSUE', quantity: 1 },
      });
      expect(noTechnician.details.fieldErrors).toHaveProperty('technicianId');
      const tooManyRepaired = await t.fail(routes.stock.move, w.admin.token, {
        params: { id },
        body: { kind: 'REFURBISHED', quantity: 2 },
      });
      expect(tooManyRepaired.details.fieldErrors).toHaveProperty('quantity');
    });
  });

  describe('defective devices', () => {
    it('marks a device defective and counts it refurbished once back in stock', async () => {
      const model = await createModel({ name: 'Tracker', kind: 'DEVICE', deviceType: 'AIS' });
      const identifier = nextIdentifier('AIS');
      await t.ok(routes.stock.receive, w.admin.token, {
        body: { modelId: model.id, units: [{ identifier }] },
      });
      const [device] = (
        await t.ok(routes.devices.list, w.admin.token, { query: { modelId: model.id } })
      ).items;
      if (!device) throw new Error('device missing');
      await t.ok(routes.devices.assign, w.admin.token, {
        params: { id: device.id },
        body: { technicianId: w.techA.id },
      });

      const marked = await t.ok(routes.devices.markDefective, w.admin.token, {
        params: { id: device.id },
      });
      expect(marked).toMatchObject({ status: 'FAULTY', holderId: null });
      expect((await modelById(model.id))?.counts).toMatchObject({ defective: 1, inStock: 0 });

      const back = await t.ok(routes.devices.assign, w.admin.token, {
        params: { id: device.id },
        body: { technicianId: null },
      });
      expect(back).toMatchObject({ status: 'IN_STOCK', refurbished: true });
      expect((await modelById(model.id))?.counts).toMatchObject({
        defective: 0,
        inStock: 1,
        refurbished: 1,
      });
      const refurbished = await t.ok(routes.devices.list, w.admin.token, {
        query: { refurbished: 'true' },
      });
      expect(refurbished.items.map((d) => d.id)).toEqual([device.id]);

      const installed = await addDevice(t, {
        type: 'AIS',
        status: 'INSTALLED',
        vehicleNumber: 'TN01ZZ0009',
      });
      const fitted = await t.fail(routes.devices.markDefective, w.admin.token, {
        params: { id: installed.id },
      });
      expect(fitted.code).toBe('DEVICE_UNAVAILABLE');
    });
  });
});
