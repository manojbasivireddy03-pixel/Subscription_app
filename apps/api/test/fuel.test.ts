import { routes } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import {
  approve,
  completeGpsWorkflow,
  findStep,
  raiseAndAccept,
  sim,
  step,
  stepFails,
  stepStatuses,
  submit,
  uploadAllPhotos,
} from './helpers/flows';
import { addDevice, createWorld, nextIdentifier, type World } from './helpers/world';

describe('fuel sensor installation', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const failures = (failure: { details: Record<string, unknown> }) =>
    failure.details.failures as string[];
  const basicDetails = (sensorSerial: string) => ({
    sensorSerial,
    tankCapacityLitres: 320,
    tankShape: 'RECTANGULAR',
    tankHeightMm: 600,
  });
  const pair = (ticketId: number) =>
    t.ok(routes.tickets.pairFuelSensor, w.techA.token, { params: { id: ticketId } });

  it('runs the GPS workflow, then pairing, calibration and verification', async () => {
    const tracker = await addDevice(t, { type: 'AIS_4G', holder: w.techA });
    const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
    const imei = tracker.identifier;
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'FUEL_SENSOR' });
    const id = ticket.id;

    // Two workflows; the second stays locked until the first is finished.
    expect(ticket.workflows.map((wf) => [wf.key, wf.position, wf.status])).toEqual([
      ['GPS', 1, 'AVAILABLE'],
      ['FUEL_SENSOR', 2, 'LOCKED'],
    ]);
    const tooEarly = await stepFails(
      t,
      w.techA,
      id,
      'FUEL_SENSOR',
      'FUEL_BASIC',
      basicDetails(sensor.identifier),
    );
    expect(tooEarly).toMatchObject({ status: 409, code: 'STEP_LOCKED' });
    const pairTooEarly = await t.fail(routes.tickets.pairFuelSensor, w.techA.token, {
      params: { id },
    });
    expect(pairTooEarly.code).toBe('STEP_LOCKED');

    const afterGps = await completeGpsWorkflow(t, w.techA, ticket, imei);
    expect(afterGps.workflows.map((wf) => wf.status)).toEqual(['COMPLETED', 'AVAILABLE']);
    expect(stepStatuses(afterGps, 'FUEL_SENSOR')[0]).toBe('AVAILABLE');
    expect((await t.fail(routes.tickets.submit, w.techA.token, { params: { id } })).code).toBe(
      'INVALID_STATE',
    );

    // Basic details: the sensor must be a fuel sensor from the technician's inventory.
    const capacityTooSmall = await stepFails(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_BASIC', {
      ...basicDetails(sensor.identifier),
      tankCapacityLitres: 5,
    });
    expect(capacityTooSmall.code).toBe('VALIDATION_ERROR');
    expect(capacityTooSmall.details.fieldErrors).toHaveProperty('tankCapacityLitres');
    const unknown = await stepFails(
      t,
      w.techA,
      id,
      'FUEL_SENSOR',
      'FUEL_BASIC',
      basicDetails(nextIdentifier('FUEL_SENSOR')),
    );
    expect(unknown.code).toBe('DEVICE_NOT_FOUND');
    const notMine = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techB });
    const foreign = await stepFails(
      t,
      w.techA,
      id,
      'FUEL_SENSOR',
      'FUEL_BASIC',
      basicDetails(notMine.identifier),
    );
    expect(foreign.code).toBe('DEVICE_NOT_IN_INVENTORY');
    const spareTracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const notASensor = await stepFails(
      t,
      w.techA,
      id,
      'FUEL_SENSOR',
      'FUEL_BASIC',
      basicDetails(spareTracker.identifier),
    );
    expect(notASensor.code).toBe('DEVICE_PLAN_MISMATCH');

    let current = await step(
      t,
      w.techA,
      id,
      'FUEL_SENSOR',
      'FUEL_BASIC',
      basicDetails(sensor.identifier.toLowerCase()),
    );
    expect(current.devices).toEqual([
      { workflow: 'FUEL_SENSOR', identifier: sensor.identifier, type: 'FUEL_SENSOR' },
      { workflow: 'GPS', identifier: imei, type: 'AIS_4G' },
    ]);

    // Pairing: fails until the technician pairs and a reading arrives.
    const unpaired = await stepFails(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_PAIRING');
    expect(unpaired).toMatchObject({ status: 422, code: 'CHECK_FAILED' });
    expect(failures(unpaired)[0]).toMatch(/not paired/);
    await sim(t, imei, { online: false });
    const cannotPair = await t.fail(routes.tickets.pairFuelSensor, w.techA.token, {
      params: { id },
    });
    expect(cannotPair.code).toBe('CHECK_FAILED');
    expect(failures(cannotPair)[0]).toMatch(/offline/);
    await sim(t, imei, { online: true });

    const paired = await pair(id);
    expect(paired.fuel).toMatchObject({
      paired: true,
      sensorSerial: sensor.identifier,
      capacityLitres: 320,
      litres: null,
    });
    expect(paired.fuel?.raw).toBeGreaterThan(0);
    await step(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_PAIRING');

    // Verification cannot be reached, and would not pass, before calibration.
    expect(
      (await stepFails(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_VERIFY', { confirmed: true })).code,
    ).toBe('STEP_LOCKED');

    // Calibration: bad tables are rejected with the reason.
    const calibrate = (points: Array<{ litres: number; raw: number }>) =>
      stepFails(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_CALIBRATION', { points });
    const falling = await calibrate([
      { litres: 0, raw: 900 },
      { litres: 150, raw: 400 },
    ]);
    expect(falling).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(falling.message).toMatch(/must rise as fuel is added/);
    expect(falling.details.fieldErrors).toHaveProperty('points');
    const overCapacity = await calibrate([
      { litres: 0, raw: 300 },
      { litres: 400, raw: 4000 },
    ]);
    expect(overCapacity.message).toMatch(/tank capacity of 320 L/);
    const tooFew = await calibrate([{ litres: 0, raw: 300 }]);
    expect(tooFew.code).toBe('VALIDATION_ERROR');

    current = await step(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_CALIBRATION', {
      points: [
        { litres: 0, raw: 300 },
        { litres: 160, raw: 2100 },
        { litres: 320, raw: 3900 },
      ],
    });
    expect(findStep(current, 'FUEL_SENSOR', 'FUEL_CALIBRATION').data?.points).toHaveLength(3);

    // Verification: the device now reports litres derived from the table.
    const reading = await sim(t, imei, { fuelRaw: 1200 });
    expect(reading.fuel).toMatchObject({ raw: 1200, litres: 80, capacityLitres: 320 });
    const unconfirmed = await stepFails(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_VERIFY', {});
    expect(unconfirmed.code).toBe('VALIDATION_ERROR');
    current = await step(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_VERIFY', { confirmed: true });
    expect(findStep(current, 'FUEL_SENSOR', 'FUEL_VERIFY').data).toMatchObject({
      litres: 80,
      tankCapacityLitres: 320,
    });

    // Photos for the fuel workflow, submit, approve: both devices are installed.
    const missing = await stepFails(t, w.techA, id, 'FUEL_SENSOR', 'PHOTOS');
    expect(missing.details.missing).toEqual(['FUEL_SENSOR_PLACEMENT', 'FUEL_TANK', 'FUEL_WIRING']);
    await uploadAllPhotos(t, w.techA, id, 'FUEL_SENSOR', 'FUEL_SENSOR');
    current = await step(t, w.techA, id, 'FUEL_SENSOR', 'PHOTOS');
    expect(current.workflows.map((wf) => wf.status)).toEqual(['COMPLETED', 'COMPLETED']);

    await submit(t, w.techA, id);
    await approve(t, w, id);
    const installed = await t.ok(routes.devices.list, w.admin.token, {
      query: { status: 'INSTALLED', q: ticket.vehicleNumber },
    });
    expect(installed.items.map((d) => d.identifier).sort()).toEqual(
      [imei, sensor.identifier].sort(),
    );
  });

  it('fails verification when the device reports no calibrated level', async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'FUEL_SENSOR' });
    await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
    await step(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_BASIC', basicDetails(sensor.identifier));
    await pair(ticket.id);
    await step(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
    await step(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_CALIBRATION', {
      points: [
        { litres: 0, raw: 300 },
        { litres: 300, raw: 3600 },
      ],
    });

    // Swapping the sensor in the simulator wipes the calibration the platform holds.
    await t.ctx.gateway.pairFuelSensor(tracker.identifier, 'FS-OTHER-01', 320);
    const failure = await stepFails(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_VERIFY', {
      confirmed: true,
    });
    expect(failure.code).toBe('CHECK_FAILED');
    expect(failures(failure)[0]).toMatch(/not reporting a calibrated fuel level/);
  });

  it('asks for pairing again when the tracker is paired with a different sensor', async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'FUEL_SENSOR' });
    await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
    await step(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_BASIC', basicDetails(sensor.identifier));
    await t.ctx.gateway.pairFuelSensor(tracker.identifier, 'FS-OTHER-02', 320);

    const failure = await stepFails(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
    expect(failures(failure)[0]).toMatch(/paired with a different sensor \(FS-OTHER-02\)/);

    await pair(ticket.id);
    await step(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
  });
});
