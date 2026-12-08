import { routes, type TicketDetail } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { devices, tickets } from '../src/db/schema';
import { createTestApp, type TestApp } from './helpers/app';
import {
  approve,
  completeGpsWorkflow,
  findStep,
  passTrackerChecks,
  raiseAndAccept,
  sim,
  step,
  stepFails,
  stepStatuses,
  submit,
  uploadAllPhotos,
} from './helpers/flows';
import {
  addDevice,
  createWorld,
  nextIdentifier,
  nextVehicleNumber,
  type Person,
  ticketBody,
  type World,
} from './helpers/world';

describe('service tickets', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const deviceByIdentifier = async (identifier: string) => {
    const list = await t.ok(routes.devices.list, w.admin.token, { query: { q: identifier } });
    return list.items.find((d) => d.identifier === identifier);
  };

  /** A vehicle with a tracker already installed by an earlier, closed ticket. */
  async function vehicleWithTracker(tech: Person, plan: 'AIS' | 'NON_AIS' = 'NON_AIS') {
    const tracker = await addDevice(t, { type: plan, holder: tech });
    const vehicleNumber = nextVehicleNumber();
    const install = await raiseAndAccept(t, w, tech, { plan, vehicleNumber });
    await completeGpsWorkflow(t, tech, install, tracker.identifier);
    await submit(t, tech, install.id);
    await approve(t, w, install.id);
    // The technician leaves with the key turned off.
    await sim(t, tracker.identifier, { ignition: false });
    return { vehicleNumber, existing: tracker.identifier, installTicketId: install.id };
  }

  const raiseService = (tech: Person, vehicleNumber: string, existing: string, plan = 'NON_AIS') =>
    raiseAndAccept(t, w, tech, {
      type: 'SERVICE',
      plan: plan as 'NON_AIS',
      vehicleNumber,
      existingDeviceIdentifier: existing,
      issueDescription: 'Vehicle not showing on the map',
      serviceChargeApplicable: true,
    });

  async function finishService(tech: Person, ticket: TicketDetail, imei: string) {
    await passTrackerChecks(t, tech, ticket, 'SERVICE', imei);
    await uploadAllPhotos(t, tech, ticket.id, 'SERVICE', ticket.plan);
    await step(t, tech, ticket.id, 'SERVICE', 'PHOTOS');
    return submit(t, tech, ticket.id);
  }

  it('starts with the repair check and shows the installed device before any IMEI is entered', async () => {
    const { vehicleNumber, existing } = await vehicleWithTracker(w.techA);
    const ticket = await raiseService(w.techA, vehicleNumber, existing);

    expect(ticket).toMatchObject({
      type: 'SERVICE',
      existingDeviceIdentifier: existing,
      issueDescription: 'Vehicle not showing on the map',
      serviceChargeApplicable: true,
    });
    expect(ticket.workflows.map((wf) => wf.key)).toEqual(['SERVICE']);
    expect(ticket.workflows[0]?.steps.map((s) => s.key)).toEqual([
      'REPAIR_CHECK',
      'IMEI',
      'CONNECTIVITY',
      'POWER_1',
      'POWER_2',
      'LOCATION',
      'RELAY',
      'PHOTOS',
    ]);

    const health = await t.ok(routes.tickets.deviceHealth, w.techA.token, {
      params: { id: ticket.id },
    });
    expect(health.identifier).toBe(existing);

    const noActions = await stepFails(t, w.techA, ticket.id, 'SERVICE', 'REPAIR_CHECK', {
      issue: 'NO_DATA',
      actions: [],
    });
    expect(noActions.code).toBe('VALIDATION_ERROR');
    expect(noActions.details.fieldErrors).toHaveProperty('actions');
  });

  it('replaces the device: the new one is installed and the old one marked faulty on approval', async () => {
    const { vehicleNumber, existing } = await vehicleWithTracker(w.techA);
    const replacement = await addDevice(t, { type: 'NON_AIS', holder: w.techA });
    const ticket = await raiseService(w.techA, vehicleNumber, existing);
    const id = ticket.id;

    const repaired = await step(t, w.techA, id, 'SERVICE', 'REPAIR_CHECK', {
      issue: 'DEVICE_DAMAGED',
      actions: ['DEVICE_REPLACED'],
      notes: 'Casing cracked, water inside',
    });
    expect(repaired.status).toBe('IN_PROGRESS');
    expect(findStep(repaired, 'SERVICE', 'REPAIR_CHECK').data).toMatchObject({
      issue: 'DEVICE_DAMAGED',
      actions: ['DEVICE_REPLACED'],
    });

    // Having recorded a replacement, the old IMEI is not acceptable.
    const sameDevice = await stepFails(t, w.techA, id, 'SERVICE', 'IMEI', { imei: existing });
    expect(sameDevice.code).toBe('VALIDATION_ERROR');
    expect(sameDevice.details.fieldErrors).toHaveProperty('imei');
    expect(sameDevice.message).toMatch(/new device/);

    const bound = await step(t, w.techA, id, 'SERVICE', 'IMEI', { imei: replacement.identifier });
    expect(bound.devices).toEqual([
      { workflow: 'SERVICE', identifier: replacement.identifier, type: 'NON_AIS' },
    ]);
    // Telemetry now follows the new device.
    const health = await t.ok(routes.tickets.deviceHealth, w.techA.token, { params: { id } });
    expect(health.identifier).toBe(replacement.identifier);

    await finishService(w.techA, bound, replacement.identifier);
    // Nothing changes hands until the IoT team approves.
    expect((await deviceByIdentifier(existing))?.status).toBe('INSTALLED');
    expect((await deviceByIdentifier(replacement.identifier))?.status).toBe('WITH_TECHNICIAN');

    const closed = await approve(t, w, id);
    expect(closed.status).toBe('CLOSED');
    expect(closed.events.at(-1)?.message).toContain(existing);
    expect(await deviceByIdentifier(replacement.identifier)).toMatchObject({
      status: 'INSTALLED',
      vehicleNumber,
      ticketId: id,
      holderId: null,
    });
    expect(await deviceByIdentifier(existing)).toMatchObject({
      status: 'FAULTY',
      holderId: null,
      ticketId: id,
    });
  });

  it('repairs in place: the installed device is re-checked and stays installed', async () => {
    const { vehicleNumber, existing } = await vehicleWithTracker(w.techB);
    const ticket = await raiseService(w.techB, vehicleNumber, existing);

    await step(t, w.techB, ticket.id, 'SERVICE', 'REPAIR_CHECK', {
      issue: 'WIRING_DAMAGE',
      actions: ['REWIRED', 'FUSE_REPLACED'],
    });
    // The device on the vehicle is not in the technician's inventory, and does not need to be.
    const bound = await step(t, w.techB, ticket.id, 'SERVICE', 'IMEI', { imei: existing });
    expect(bound.devices[0]?.identifier).toBe(existing);

    await finishService(w.techB, bound, existing);
    await approve(t, w, ticket.id);
    expect(await deviceByIdentifier(existing)).toMatchObject({
      status: 'INSTALLED',
      vehicleNumber,
      ticketId: ticket.id,
    });
  });

  it('still applies the inventory and plan rules to a different device', async () => {
    const { vehicleNumber, existing } = await vehicleWithTracker(w.techA);
    const ticket = await raiseService(w.techA, vehicleNumber, existing);
    await step(t, w.techA, ticket.id, 'SERVICE', 'REPAIR_CHECK', {
      issue: 'DEVICE_DAMAGED',
      actions: ['DEVICE_REPLACED'],
    });

    const notHeld = await addDevice(t, { type: 'NON_AIS', holder: w.techB });
    const wrongType = await addDevice(t, { type: 'AIS_4G', holder: w.techA });
    expect(
      (await stepFails(t, w.techA, ticket.id, 'SERVICE', 'IMEI', { imei: notHeld.identifier }))
        .code,
    ).toBe('DEVICE_NOT_IN_INVENTORY');
    expect(
      (await stepFails(t, w.techA, ticket.id, 'SERVICE', 'IMEI', { imei: wrongType.identifier }))
        .code,
    ).toBe('DEVICE_PLAN_MISMATCH');
  });

  it('runs the fuel workflow again on a fuel plan, and retires a sensor replaced during rework', async () => {
    // First visit: install tracker and sensor.
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
    const vehicleNumber = nextVehicleNumber();
    const basic = (sensorSerial: string) => ({
      sensorSerial,
      tankCapacityLitres: 200,
      tankShape: 'CYLINDRICAL',
      tankHeightMm: 500,
    });
    const table = {
      points: [
        { litres: 0, raw: 200 },
        { litres: 200, raw: 3000 },
      ],
    };
    const fuelSteps = async (ticketId: number, sensorSerial: string) => {
      await step(t, w.techA, ticketId, 'FUEL_SENSOR', 'FUEL_BASIC', basic(sensorSerial));
      await t.ok(routes.tickets.pairFuelSensor, w.techA.token, { params: { id: ticketId } });
      await step(t, w.techA, ticketId, 'FUEL_SENSOR', 'FUEL_PAIRING');
      await step(t, w.techA, ticketId, 'FUEL_SENSOR', 'FUEL_CALIBRATION', table);
      await step(t, w.techA, ticketId, 'FUEL_SENSOR', 'FUEL_VERIFY', { confirmed: true });
      await uploadAllPhotos(t, w.techA, ticketId, 'FUEL_SENSOR', 'FUEL_SENSOR');
      await step(t, w.techA, ticketId, 'FUEL_SENSOR', 'PHOTOS');
    };
    const install = await raiseAndAccept(t, w, w.techA, { plan: 'FUEL_SENSOR', vehicleNumber });
    await completeGpsWorkflow(t, w.techA, install, tracker.identifier);
    await fuelSteps(install.id, sensor.identifier);
    await submit(t, w.techA, install.id);
    await approve(t, w, install.id);
    await sim(t, tracker.identifier, { ignition: false });

    // Second visit: service on the same vehicle, replacing only the sensor.
    const service = await raiseService(w.techA, vehicleNumber, tracker.identifier, 'FUEL_SENSOR');
    expect(service.workflows.map((wf) => wf.key)).toEqual(['SERVICE', 'FUEL_SENSOR']);
    const repairView = await t.ok(routes.tickets.deviceHealth, w.techA.token, {
      params: { id: service.id },
    });
    expect(repairView.fuel).toMatchObject({ paired: true, sensorSerial: sensor.identifier });

    await step(t, w.techA, service.id, 'SERVICE', 'REPAIR_CHECK', {
      issue: 'FUEL_SENSOR_ERROR',
      actions: ['FUEL_SENSOR_REPLACED', 'FUEL_RECALIBRATED'],
    });
    const bound = await step(t, w.techA, service.id, 'SERVICE', 'IMEI', {
      imei: tracker.identifier,
    });
    await passTrackerChecks(t, w.techA, bound, 'SERVICE', tracker.identifier);
    await uploadAllPhotos(t, w.techA, service.id, 'SERVICE', 'FUEL_SENSOR');
    await step(t, w.techA, service.id, 'SERVICE', 'PHOTOS');

    // A sensor fitted on some other vehicle is not acceptable; the one on this vehicle is,
    // even though it is not in the technician's inventory.
    const elsewhere = await addDevice(t, {
      type: 'FUEL_SENSOR',
      status: 'INSTALLED',
      vehicleNumber: nextVehicleNumber(),
    });
    const foreign = await stepFails(
      t,
      w.techA,
      service.id,
      'FUEL_SENSOR',
      'FUEL_BASIC',
      basic(elsewhere.identifier),
    );
    expect(foreign.code).toBe('DEVICE_NOT_IN_INVENTORY');
    await fuelSteps(service.id, sensor.identifier);
    await submit(t, w.techA, service.id);

    // The reviewer wants the sensor replaced after all: rework from the fuel basic details.
    const rework = await t.ok(routes.tickets.review, w.admin.token, {
      params: { id: service.id },
      body: {
        decision: 'REJECT',
        note: 'Readings are still noisy. Replace the sensor.',
        reopenFrom: { workflow: 'FUEL_SENSOR', step: 'FUEL_BASIC' },
      },
    });
    expect(rework.workflows.map((wf) => wf.status)).toEqual(['COMPLETED', 'AVAILABLE']);
    expect(stepStatuses(rework, 'FUEL_SENSOR')).toEqual([
      'AVAILABLE',
      'LOCKED',
      'LOCKED',
      'LOCKED',
      'LOCKED',
    ]);

    const newSensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
    await step(t, w.techA, service.id, 'FUEL_SENSOR', 'FUEL_BASIC', basic(newSensor.identifier));
    // The tracker is still paired with the old sensor until the technician pairs again.
    const stalePairing = await stepFails(t, w.techA, service.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
    expect(stalePairing.code).toBe('CHECK_FAILED');
    await t.ok(routes.tickets.pairFuelSensor, w.techA.token, { params: { id: service.id } });
    await step(t, w.techA, service.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
    await step(t, w.techA, service.id, 'FUEL_SENSOR', 'FUEL_CALIBRATION', table);
    await step(t, w.techA, service.id, 'FUEL_SENSOR', 'FUEL_VERIFY', { confirmed: true });
    // The photos from the first attempt are still there.
    await step(t, w.techA, service.id, 'FUEL_SENSOR', 'PHOTOS');
    await submit(t, w.techA, service.id);
    await approve(t, w, service.id);

    expect((await deviceByIdentifier(newSensor.identifier))?.status).toBe('INSTALLED');
    expect((await deviceByIdentifier(sensor.identifier))?.status).toBe('FAULTY');
    expect((await deviceByIdentifier(tracker.identifier))?.status).toBe('INSTALLED');
    expect((await deviceByIdentifier(elsewhere.identifier))?.status).toBe('INSTALLED');
  });
});

describe('the device a service ticket names', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const deviceByIdentifier = async (identifier: string) => {
    const list = await t.ok(routes.devices.list, w.admin.token, { query: { q: identifier } });
    return list.items.find((d) => d.identifier === identifier);
  };
  const serviceBody = (vehicleNumber: string, existingDeviceIdentifier?: string) =>
    ticketBody({ type: 'SERVICE', plan: 'NON_AIS', vehicleNumber, existingDeviceIdentifier });

  /** Devices a mistyped IMEI could land on, none of them on the ticket's vehicle. */
  async function devicesThatAreNotOnTheVehicle() {
    return {
      'held by another technician': await addDevice(t, { type: 'NON_AIS', holder: w.techB }),
      'installed on another vehicle': await addDevice(t, {
        type: 'NON_AIS',
        status: 'INSTALLED',
        vehicleNumber: nextVehicleNumber(),
      }),
      'reported lost': await addDevice(t, { type: 'NON_AIS', holder: w.techB, status: 'LOST' }),
      'in warehouse stock': await addDevice(t, { type: 'NON_AIS' }),
    };
  }

  it('must be installed on that vehicle for the ticket to be raised', async () => {
    const vehicleNumber = nextVehicleNumber();
    const onVehicle = await addDevice(t, { type: 'NON_AIS', status: 'INSTALLED', vehicleNumber });
    const raise = (existing?: string) =>
      t.send(routes.tickets.create, w.admin.token, { body: serviceBody(vehicleNumber, existing) });
    const fieldErrors = (body: unknown) =>
      (body as { error: { code: string; details: { fieldErrors: Record<string, string[]> } } })
        .error;

    const unknown = await raise(nextIdentifier('NON_AIS'));
    expect(unknown.status).toBe(400);
    expect(fieldErrors(unknown.body)).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: {
        fieldErrors: {
          existingDeviceIdentifier: [
            'No device with this identifier is in inventory. Check the number.',
          ],
        },
      },
    });

    for (const [what, device] of Object.entries(await devicesThatAreNotOnTheVehicle())) {
      const refused = await raise(device.identifier);
      expect(refused.status, what).toBe(400);
      expect(
        fieldErrors(refused.body).details.fieldErrors.existingDeviceIdentifier?.[0],
        what,
      ).toBe(
        `Inventory does not show this device as installed on ${vehicleNumber}. Check the number, or leave it empty.`,
      );
    }
    const before = (await t.ok(routes.tickets.list, w.sales.token, { query: { q: vehicleNumber } }))
      .total;
    expect(before).toBe(0);

    // The right device, however it is typed, and no device at all are both fine.
    const spaced = onVehicle.identifier.replace(/(\d{5})/g, '$1 ');
    expect((await raise(spaced)).status).toBe(200);
    expect((await raise()).status).toBe(200);
    // An installation has no device on the vehicle yet: the field is dropped, not checked.
    const install = await t.ok(routes.tickets.create, w.admin.token, {
      body: ticketBody({ existingDeviceIdentifier: nextIdentifier('AIS') }),
    });
    expect(install.existingDeviceIdentifier).toBeNull();
  });

  it('opens nothing on a ticket that already names a device from somewhere else', async () => {
    const strays = await devicesThatAreNotOnTheVehicle();
    for (const [what, stray] of Object.entries(strays)) {
      // A ticket from before the check at the door: the wrong IMEI is already on its row.
      const ticket = await raiseAndAccept(t, w, w.techA, serviceBody(nextVehicleNumber()));
      await t.ctx.db
        .update(tickets)
        .set({ existingDeviceIdentifier: stray.identifier })
        .where(eq(tickets.id, ticket.id));
      const before = await deviceByIdentifier(stray.identifier);

      // No telemetry of that device for the assignee (or anyone, through this ticket)...
      for (const who of [w.techA, w.sales]) {
        const health = await t.fail(routes.tickets.deviceHealth, who.token, {
          params: { id: ticket.id },
        });
        expect(health, what).toMatchObject({ status: 404, code: 'DEVICE_NOT_FOUND' });
      }
      // ...and no binding it without holding it.
      await step(t, w.techA, ticket.id, 'SERVICE', 'REPAIR_CHECK', {
        issue: 'NO_DATA',
        actions: ['REWIRED'],
      });
      const bind = await stepFails(t, w.techA, ticket.id, 'SERVICE', 'IMEI', {
        imei: stray.identifier,
      });
      expect(bind, what).toMatchObject({ status: 409, code: 'DEVICE_NOT_IN_INVENTORY' });
      expect(await deviceByIdentifier(stray.identifier), what).toEqual(before);
    }
  });

  it('is not written off on approval unless inventory has it on the vehicle', async () => {
    // Somebody else's vehicle carries this tracker. A legacy ticket names it by mistake.
    const otherVehicle = nextVehicleNumber();
    const innocent = await addDevice(t, {
      type: 'NON_AIS',
      status: 'INSTALLED',
      vehicleNumber: otherVehicle,
    });
    const replacement = await addDevice(t, { type: 'NON_AIS', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, serviceBody(nextVehicleNumber()));
    await t.ctx.db
      .update(tickets)
      .set({ existingDeviceIdentifier: innocent.identifier })
      .where(eq(tickets.id, ticket.id));

    await step(t, w.techA, ticket.id, 'SERVICE', 'REPAIR_CHECK', {
      issue: 'DEVICE_DAMAGED',
      actions: ['DEVICE_REPLACED'],
    });
    const bound = await step(t, w.techA, ticket.id, 'SERVICE', 'IMEI', {
      imei: replacement.identifier,
    });
    await passTrackerChecks(t, w.techA, bound, 'SERVICE', replacement.identifier);
    await uploadAllPhotos(t, w.techA, ticket.id, 'SERVICE', ticket.plan);
    await step(t, w.techA, ticket.id, 'SERVICE', 'PHOTOS');
    await submit(t, w.techA, ticket.id);
    const closed = await approve(t, w, ticket.id);

    expect(closed.events.at(-1)?.message).not.toContain(innocent.identifier);
    expect(await deviceByIdentifier(innocent.identifier)).toMatchObject({
      status: 'INSTALLED',
      vehicleNumber: otherVehicle,
      ticketId: null,
    });
    expect((await deviceByIdentifier(replacement.identifier))?.status).toBe('INSTALLED');
  });

  it("cannot be activated once it is no longer the technician's to fit", async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
    await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
    await submit(t, w.techA, ticket.id);
    // The device changed hands behind the ticket's back (bad data, an old bug).
    await t.ctx.db.update(devices).set({ holderId: w.techB.id }).where(eq(devices.id, tracker.id));

    const refused = await t.fail(routes.tickets.review, w.admin.token, {
      params: { id: ticket.id },
      body: { decision: 'APPROVE' },
    });
    expect(refused).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    expect(refused.message).toContain(tracker.identifier);
    expect(await deviceByIdentifier(tracker.identifier)).toMatchObject({
      status: 'WITH_TECHNICIAN',
      holderId: w.techB.id,
      vehicleNumber: null,
    });
    const still = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
    expect(still.status).toBe('IN_REVIEW');
    // The way out is the usual one: send it back to the step that bound the device.
    const rework = await t.ok(routes.tickets.review, w.admin.token, {
      params: { id: ticket.id },
      body: {
        decision: 'REJECT',
        note: 'The tracker on this ticket is not yours. Enter the one you fitted.',
        reopenFrom: { workflow: 'GPS', step: 'IMEI' },
      },
    });
    expect(rework.status).toBe('REWORK');
  });
});

describe('dashcam installation', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  it('runs vehicle, IMEI, connectivity, power and camera checks, then photos', async () => {
    const dashcam = await addDevice(t, { type: 'DASHCAM', holder: w.techA });
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'DASHCAM' });
    const id = ticket.id;
    expect(ticket.workflows[0]?.steps.map((s) => s.key)).toEqual([
      'VEHICLE_TYPE',
      'IMEI',
      'CONNECTIVITY',
      'POWER_1',
      'POWER_2',
      'CAMERA_CHECK',
      'PHOTOS',
    ]);

    await step(t, w.techA, id, 'DASHCAM', 'VEHICLE_TYPE', {
      vehicleType: 'BUS',
      batteryVoltage: '24V',
    });
    const mismatch = await stepFails(t, w.techA, id, 'DASHCAM', 'IMEI', {
      imei: tracker.identifier,
    });
    expect(mismatch.code).toBe('DEVICE_PLAN_MISMATCH');
    const bound = await step(t, w.techA, id, 'DASHCAM', 'IMEI', { imei: dashcam.identifier });
    await passTrackerChecks(t, w.techA, bound, 'DASHCAM', dashcam.identifier);

    await sim(t, dashcam.identifier, { cameraCabinOk: false, sdCardOk: false });
    const unhealthy = await stepFails(t, w.techA, id, 'DASHCAM', 'CAMERA_CHECK', {
      angleConfirmed: true,
    });
    expect(unhealthy).toMatchObject({ status: 422, code: 'CHECK_FAILED' });
    expect(unhealthy.details.failures).toEqual([
      'Cabin camera is not streaming. Check its cable, then reload.',
      'Memory card is missing or faulty. Reseat or replace it, then reload.',
    ]);
    const fixed = await sim(t, dashcam.identifier, {
      cameraCabinOk: true,
      sdCardOk: true,
    });
    expect(fixed).toMatchObject({
      camera: { roadOk: true, cabinOk: true, sdCardOk: true },
      relay: null,
      fuel: null,
    });
    await step(t, w.techA, id, 'DASHCAM', 'CAMERA_CHECK', { angleConfirmed: true });

    const missing = await stepFails(t, w.techA, id, 'DASHCAM', 'PHOTOS');
    expect(missing.details.missing).toContain('DASHCAM_MOUNT');
    await uploadAllPhotos(t, w.techA, id, 'DASHCAM', 'DASHCAM');
    await step(t, w.techA, id, 'DASHCAM', 'PHOTOS');
    await submit(t, w.techA, id);
    expect((await approve(t, w, id)).status).toBe('CLOSED');
  });
});
