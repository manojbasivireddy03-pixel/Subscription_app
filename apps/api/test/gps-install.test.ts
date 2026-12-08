import { type DeviceHealth, routes } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SimulatorGateway } from '../src/gateway/simulator';
import { createTestApp, type TestApp } from './helpers/app';
import {
  approve,
  CHENNAI,
  completeGpsWorkflow,
  FAR_FROM_CHENNAI,
  findStep,
  passTrackerChecks,
  raise,
  raiseAndAccept,
  relay,
  relayTest,
  sim,
  step,
  stepFails,
  stepStatuses,
  submit,
  upload,
  uploadAllPhotos,
} from './helpers/flows';
import { addDevice, createWorld, nextIdentifier, type World } from './helpers/world';

describe('GPS installation', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const failures = (failure: { details: Record<string, unknown> }) =>
    failure.details.failures as string[];

  it('creates the eight steps with only the first one available', async () => {
    const ticket = await raise(t, w, { plan: 'AIS' });
    expect(ticket.workflows).toHaveLength(1);
    expect(ticket.workflows[0]).toMatchObject({ key: 'GPS', position: 1, status: 'AVAILABLE' });
    expect(ticket.workflows[0]?.steps.map((s) => [s.position, s.key, s.status])).toEqual([
      [1, 'VEHICLE_TYPE', 'AVAILABLE'],
      [2, 'IMEI', 'LOCKED'],
      [3, 'CONNECTIVITY', 'LOCKED'],
      [4, 'POWER_1', 'LOCKED'],
      [5, 'POWER_2', 'LOCKED'],
      [6, 'LOCATION', 'LOCKED'],
      [7, 'RELAY', 'LOCKED'],
      [8, 'PHOTOS', 'LOCKED'],
    ]);
  });

  it('runs a whole installation with a relay, failing each telemetry check before passing it', async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const imei = tracker.identifier;
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS', relayInstallation: true });
    const id = ticket.id;

    // Step 1: vehicle type. The first completed step moves the ticket to IN_PROGRESS.
    const badVehicle = await stepFails(t, w.techA, id, 'GPS', 'VEHICLE_TYPE', {
      vehicleType: 'SPACESHIP',
      batteryVoltage: '24V',
    });
    expect(badVehicle.code).toBe('VALIDATION_ERROR');
    expect(badVehicle.details.fieldErrors).toHaveProperty('vehicleType');
    let current = await step(t, w.techA, id, 'GPS', 'VEHICLE_TYPE', {
      vehicleType: 'TRUCK',
      batteryVoltage: '24V',
    });
    expect(current.status).toBe('IN_PROGRESS');
    expect(findStep(current, 'GPS', 'VEHICLE_TYPE')).toMatchObject({
      status: 'COMPLETED',
      data: { vehicleType: 'TRUCK', batteryVoltage: '24V' },
      completedAt: t.clock.now().toISOString(),
    });

    // Step 2: IMEI binds the device to the ticket.
    current = await step(t, w.techA, id, 'GPS', 'IMEI', { imei });
    expect(current.devices).toEqual([{ workflow: 'GPS', identifier: imei, type: 'AIS' }]);
    expect(findStep(current, 'GPS', 'IMEI').data).toMatchObject({ imei, deviceType: 'AIS' });

    // Step 3: connectivity.
    await sim(t, imei, { online: false, simVerified: false });
    const offline = await stepFails(t, w.techA, id, 'GPS', 'CONNECTIVITY');
    expect(offline).toMatchObject({ status: 422, code: 'CHECK_FAILED' });
    expect(failures(offline)).toHaveLength(2);
    expect(failures(offline)[0]).toMatch(/offline/i);
    expect(failures(offline)[1]).toMatch(/SIM is not verified/);
    await sim(t, imei, { online: true, simVerified: true });
    current = await step(t, w.techA, id, 'GPS', 'CONNECTIVITY');
    const snapshot = findStep(current, 'GPS', 'CONNECTIVITY').data?.health as DeviceHealth;
    expect(snapshot).toMatchObject({ identifier: imei, online: true, simVerified: true });

    // Step 4: power check 1 wants the ignition off.
    await sim(t, imei, { ignition: true, powerConnected: false });
    const keyOn = await stepFails(t, w.techA, id, 'GPS', 'POWER_1');
    expect(keyOn.code).toBe('CHECK_FAILED');
    expect(failures(keyOn)).toEqual([
      'Main power is not connected. Check the power wire and the fuse, then reload.',
      'Ignition is still ON. Turn the key off and reload.',
    ]);
    await sim(t, imei, { ignition: false, powerConnected: true });
    await step(t, w.techA, id, 'GPS', 'POWER_1');

    // Step 5: power check 2 wants it on.
    const keyOff = await stepFails(t, w.techA, id, 'GPS', 'POWER_2');
    expect(keyOff.code).toBe('CHECK_FAILED');
    expect(failures(keyOff)).toEqual(['Ignition is OFF. Turn the key on and reload.']);
    await sim(t, imei, { ignition: true });
    await step(t, w.techA, id, 'GPS', 'POWER_2');

    // Step 6: location, first with no fix, then too far from the phone.
    await sim(t, imei, { hasGpsFix: false });
    const noFix = await stepFails(t, w.techA, id, 'GPS', 'LOCATION', { phone: CHENNAI });
    expect(failures(noFix)[0]).toMatch(/no GPS fix/);
    await sim(t, imei, { hasGpsFix: true });
    const tooFar = await stepFails(t, w.techA, id, 'GPS', 'LOCATION', { phone: FAR_FROM_CHENNAI });
    expect(tooFar.code).toBe('CHECK_FAILED');
    expect(failures(tooFar)[0]).toMatch(/km from your phone. It must be within 500 m/);
    current = await step(t, w.techA, id, 'GPS', 'LOCATION', { phone: CHENNAI });
    expect(findStep(current, 'GPS', 'LOCATION').data).toMatchObject({ distanceMetres: 0 });

    // Step 7: relay. Both commands must be acknowledged and the vehicle restored.
    const untested = await stepFails(t, w.techA, id, 'GPS', 'RELAY', { engineCutConfirmed: true });
    expect(untested.code).toBe('CHECK_FAILED');
    expect(failures(untested)[0]).toMatch(/Relay test is not complete/);
    // Power check 2 left the key on. The relay is never cut on a running engine.
    const engineRunning = await t.fail(routes.tickets.relayCommand, w.techA.token, {
      params: { id },
      body: { command: 'IMMOBILISE' },
    });
    expect(engineRunning).toMatchObject({ status: 422, code: 'CHECK_FAILED' });
    expect(failures(engineRunning)).toEqual([
      'Ignition is ON. Park the vehicle, turn the key off, then tap Immobilise vehicle again.',
    ]);
    await sim(t, imei, { ignition: false });
    const immobilised = await relay(t, w.techA, id, 'IMMOBILISE');
    expect(immobilised.relay).toMatchObject({ state: 'IMMOBILISED', testPassed: false });
    const stillCut = await stepFails(t, w.techA, id, 'GPS', 'RELAY', { engineCutConfirmed: true });
    expect(failures(stillCut)[0]).toMatch(/still immobilised/);
    const restored = await relay(t, w.techA, id, 'MOBILISE');
    expect(restored.relay).toMatchObject({
      state: 'NORMAL',
      testPassed: true,
      lastCommand: 'MOBILISE',
    });
    const unconfirmed = await stepFails(t, w.techA, id, 'GPS', 'RELAY', {});
    expect(unconfirmed.code).toBe('VALIDATION_ERROR');
    current = await step(t, w.techA, id, 'GPS', 'RELAY', { engineCutConfirmed: true });
    expect(stepStatuses(current, 'GPS').slice(-2)).toEqual(['COMPLETED', 'AVAILABLE']);

    // Step 8: photos. Every required slot, then submit.
    await upload(t, w.techA, id, 'GPS', 'DEVICE_IMEI');
    const missing = await stepFails(t, w.techA, id, 'GPS', 'PHOTOS');
    expect(missing).toMatchObject({ status: 422, code: 'PHOTOS_MISSING' });
    expect(missing.details.missing).toEqual([
      'POWER_IGNITION',
      'EARTHING',
      'DEVICE_PLACEMENT',
      'REFLECTOR',
      'VEHICLE_NUMBER_PLATE',
    ]);
    expect(missing.message).toMatch(/Earthing connection photo/);
    const early = await t.fail(routes.tickets.submit, w.techA.token, { params: { id } });
    expect(early).toMatchObject({ status: 409, code: 'INVALID_STATE' });

    await uploadAllPhotos(t, w.techA, id, 'GPS', 'AIS');
    current = await step(t, w.techA, id, 'GPS', 'PHOTOS');
    expect(current.workflows[0]?.status).toBe('COMPLETED');
    expect(stepStatuses(current, 'GPS').every((s) => s === 'COMPLETED')).toBe(true);
    expect(current.photos).toHaveLength(6);

    const submitted = await submit(t, w.techA, id);
    expect(submitted.status).toBe('IN_REVIEW');
    expect(submitted.events.at(-1)).toMatchObject({ type: 'SUBMITTED', actorName: 'Tech A' });

    // In review the ticket is read-only for the technician.
    const locked = await stepFails(t, w.techA, id, 'GPS', 'PHOTOS');
    expect(locked).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    expect((await t.fail(routes.tickets.submit, w.techA.token, { params: { id } })).code).toBe(
      'INVALID_STATE',
    );

    // Approval closes the ticket and installs the device on the vehicle.
    const closed = await approve(t, w, id);
    expect(closed.status).toBe('CLOSED');
    expect(closed.closedAt).toBe(t.clock.now().toISOString());
    expect(closed.review).toMatchObject({ decision: 'APPROVE', reviewerName: 'Admin Person' });
    expect(closed.events.map((e) => e.type)).toEqual([
      'CREATED',
      'BROADCAST',
      'ACCEPTED',
      ...Array<string>(8).fill('STEP_COMPLETED'),
      'SUBMITTED',
      'APPROVED',
    ]);

    const stock = await t.ok(routes.devices.list, w.admin.token, { query: { q: imei } });
    expect(stock.items[0]).toMatchObject({
      identifier: imei,
      status: 'INSTALLED',
      holderId: null,
      vehicleNumber: ticket.vehicleNumber,
      ticketId: id,
    });
    const mine = await t.ok(routes.me.inventory, w.techA.token);
    expect(mine.items.map((d) => d.identifier)).not.toContain(imei);
  });

  it('skips the relay check when the ticket has no relay', async () => {
    const tracker = await addDevice(t, { type: 'NON_AIS', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, {
      plan: 'NON_AIS',
      relayInstallation: false,
    });
    await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
      vehicleType: 'LCV',
      batteryVoltage: '12V',
    });
    await step(t, w.techA, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });
    await step(t, w.techA, ticket.id, 'GPS', 'CONNECTIVITY');
    await step(t, w.techA, ticket.id, 'GPS', 'POWER_1');
    await sim(t, tracker.identifier, { ignition: true });
    await step(t, w.techA, ticket.id, 'GPS', 'POWER_2');

    // No phone position: the check passes on the device having a fix at all.
    const afterLocation = await step(t, w.techA, ticket.id, 'GPS', 'LOCATION', {});
    expect(findStep(afterLocation, 'GPS', 'RELAY')).toMatchObject({
      status: 'SKIPPED',
      data: null,
      completedAt: null,
    });
    expect(findStep(afterLocation, 'GPS', 'PHOTOS').status).toBe('AVAILABLE');

    const noRelayStep = await stepFails(t, w.techA, ticket.id, 'GPS', 'RELAY', {
      engineCutConfirmed: true,
    });
    expect(noRelayStep).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    const noRelayCommand = await t.fail(routes.tickets.relayCommand, w.techA.token, {
      params: { id: ticket.id },
      body: { command: 'IMMOBILISE' },
    });
    expect(noRelayCommand.code).toBe('INVALID_STATE');

    await uploadAllPhotos(t, w.techA, ticket.id, 'GPS', 'NON_AIS');
    await step(t, w.techA, ticket.id, 'GPS', 'PHOTOS');
    expect((await submit(t, w.techA, ticket.id)).status).toBe('IN_REVIEW');
  });

  describe('IMEI step', () => {
    it('rejects a device that does not match the plan', async () => {
      const wrongType = await addDevice(t, { type: 'NON_AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS_4G' });
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'BUS',
        batteryVoltage: '24V',
      });

      const failure = await stepFails(t, w.techA, ticket.id, 'GPS', 'IMEI', {
        imei: wrongType.identifier,
      });
      expect(failure).toMatchObject({ status: 400, code: 'DEVICE_PLAN_MISMATCH' });
      expect(failure.message).toMatch(/^Device type is not matching with the plan/);
      expect(failure.message).toMatch(/Non-AIS.*AIS-4G/);

      const after = await t.ok(routes.tickets.get, w.techA.token, { params: { id: ticket.id } });
      expect(findStep(after, 'GPS', 'IMEI').status).toBe('AVAILABLE');
      expect(after.devices).toEqual([]);
    });

    it('rejects a device the technician does not hold', async () => {
      const inStock = await addDevice(t, { type: 'AIS' });
      const someoneElses = await addDevice(t, { type: 'AIS', holder: w.techB });
      const lost = await addDevice(t, { type: 'AIS', holder: w.techA, status: 'LOST' });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'CAR',
        batteryVoltage: '12V',
      });

      for (const device of [inStock, someoneElses, lost]) {
        const failure = await stepFails(t, w.techA, ticket.id, 'GPS', 'IMEI', {
          imei: device.identifier,
        });
        expect(failure).toMatchObject({ status: 409, code: 'DEVICE_NOT_IN_INVENTORY' });
      }
    });

    it('rejects an unknown IMEI and a malformed one', async () => {
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'CAR',
        batteryVoltage: '12V',
      });

      const unknown = await stepFails(t, w.techA, ticket.id, 'GPS', 'IMEI', {
        imei: nextIdentifier('AIS'),
      });
      expect(unknown).toMatchObject({ status: 404, code: 'DEVICE_NOT_FOUND' });

      const malformed = await stepFails(t, w.techA, ticket.id, 'GPS', 'IMEI', {
        imei: '123456789012345',
      });
      expect(malformed.code).toBe('VALIDATION_ERROR');
      expect(malformed.details.fieldErrors).toHaveProperty('imei');
    });

    it('refuses a device that is already bound to another running ticket', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const vehicle = { vehicleType: 'TRUCK', batteryVoltage: '24V' };
      const first = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await step(t, w.techA, first.id, 'GPS', 'VEHICLE_TYPE', vehicle);
      await step(t, w.techA, first.id, 'GPS', 'IMEI', { imei: tracker.identifier });

      const second = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await step(t, w.techA, second.id, 'GPS', 'VEHICLE_TYPE', vehicle);
      const failure = await stepFails(t, w.techA, second.id, 'GPS', 'IMEI', {
        imei: tracker.identifier,
      });
      expect(failure).toMatchObject({ status: 409, code: 'DEVICE_UNAVAILABLE' });
      expect(failure.message).toContain(String(first.id));

      // Cancelling the first ticket frees the device again.
      await t.ok(routes.tickets.cancel, w.sales.token, {
        params: { id: first.id },
        body: { reason: 'Duplicate ticket' },
      });
      const bound = await step(t, w.techA, second.id, 'GPS', 'IMEI', { imei: tracker.identifier });
      expect(bound.devices).toHaveLength(1);
    });
  });

  describe('step order and ownership', () => {
    it('answers STEP_LOCKED for a step whose turn has not come', async () => {
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      const failure = await stepFails(t, w.techA, ticket.id, 'GPS', 'CONNECTIVITY');
      expect(failure).toMatchObject({ status: 409, code: 'STEP_LOCKED' });
      expect(failure.message).toMatch(/Select vehicle type/);

      const relayTooEarly = await t.fail(routes.tickets.relayCommand, w.techA.token, {
        params: { id: ticket.id },
        body: { command: 'IMMOBILISE' },
      });
      expect(relayTooEarly.code).toBe('STEP_LOCKED');
    });

    it('answers INVALID_STATE for a step that is already completed', async () => {
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      const body = { vehicleType: 'TRUCK', batteryVoltage: '24V' };
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', body);
      const again = await stepFails(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', body);
      expect(again).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    });

    it('answers NOT_FOUND for a workflow the ticket does not have', async () => {
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      const failure = await stepFails(t, w.techA, ticket.id, 'FUEL_SENSOR', 'FUEL_BASIC', {});
      expect(failure).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    });

    it('lets only the assignee work on, read or check the device of a ticket', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS', foPhone: '9876509999' });
      const params = { id: ticket.id };
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'TRUCK',
        batteryVoltage: '24V',
      });
      await step(t, w.techA, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });

      // Another technician: no reading, no working, no telemetry.
      expect(await t.fail(routes.tickets.get, w.techB.token, { params })).toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect((await t.fail(routes.tickets.deviceHealth, w.techB.token, { params })).code).toBe(
        'FORBIDDEN',
      );
      expect((await stepFails(t, w.techB, ticket.id, 'GPS', 'CONNECTIVITY')).code).toBe(
        'FORBIDDEN',
      );
      expect((await t.fail(routes.tickets.submit, w.techB.token, { params })).code).toBe(
        'FORBIDDEN',
      );
      expect((await t.ok(routes.me.tickets, w.techB.token)).items).toEqual([]);

      // The assignee and staff see everything, including the owner's phone.
      const mine = await t.ok(routes.tickets.get, w.techA.token, { params });
      expect(mine.foPhone).toBe('9876509999');
      const staffView = await t.ok(routes.tickets.get, w.admin.token, { params });
      expect(staffView.foPhone).toBe('9876509999');
      const health = await t.ok(routes.tickets.deviceHealth, w.sales.token, { params });
      expect(health).toMatchObject({ identifier: tracker.identifier, deviceType: 'AIS' });
      expect((await t.fail(routes.tickets.get, w.techA.token, { params: { id: 55 } })).code).toBe(
        'NOT_FOUND',
      );
    });

    it('has no telemetry to show before the IMEI step of an installation', async () => {
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      const failure = await t.fail(routes.tickets.deviceHealth, w.techA.token, {
        params: { id: ticket.id },
      });
      expect(failure).toMatchObject({ status: 404, code: 'DEVICE_NOT_FOUND' });
    });
  });

  describe('simulated telemetry', () => {
    const firstTwoSteps = async (tech: World['techA'], ticketId: number, imei: string) => {
      await step(t, tech, ticketId, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'TRUCK',
        batteryVoltage: '24V',
      });
      await step(t, tech, ticketId, 'GPS', 'IMEI', { imei });
    };

    it('reads a healthy default state for a device the simulator has never seen', async () => {
      const tracker = await addDevice(t, { type: 'AIS_4G', holder: w.techBlr });
      const ticket = await raiseAndAccept(t, w, w.techBlr, {
        plan: 'AIS_4G',
        city: 'Bengaluru',
        state: 'Karnataka',
      });
      await firstTwoSteps(w.techBlr, ticket.id, tracker.identifier);

      const health = await t.ok(routes.tickets.deviceHealth, w.techBlr.token, {
        params: { id: ticket.id },
      });
      expect(health).toEqual({
        identifier: tracker.identifier,
        deviceType: 'AIS_4G',
        online: true,
        ignition: false,
        powerConnected: true,
        simNumber: '5755000000001',
        simVerified: true,
        // The GPS fix defaults to the centre of the ticket's city.
        location: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru, Karnataka' },
        lastPacketAt: t.clock.now().toISOString(),
        relay: { state: 'NORMAL', testPassed: false, lastCommand: null, lastCommandAt: null },
        fuel: {
          paired: false,
          sensorSerial: null,
          raw: null,
          litres: null,
          capacityLitres: null,
          updatedAt: null,
        },
        camera: null,
      });
    });

    it('reports a device that stopped sending data as offline with its last packet time', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await firstTwoSteps(w.techA, ticket.id, tracker.identifier);
      const wentOfflineAt = t.clock.now().toISOString();
      await sim(t, tracker.identifier, { online: false });
      t.clock.advanceMinutes(20);

      const health = await t.ok(routes.tickets.deviceHealth, w.techA.token, {
        params: { id: ticket.id },
      });
      expect(health).toMatchObject({ online: false, lastPacketAt: wentOfflineAt });
      expect((await stepFails(t, w.techA, ticket.id, 'GPS', 'CONNECTIVITY')).code).toBe(
        'CHECK_FAILED',
      );

      await sim(t, tracker.identifier, { online: true });
      await step(t, w.techA, ticket.id, 'GPS', 'CONNECTIVITY');
    });

    it('moves the device when the demo controls set coordinates, and reads back the same state', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const params = { identifier: tracker.identifier };
      const moved = await t.ok(routes.simulator.patch, w.sales.token, {
        params,
        body: { lat: 11.0168, lng: 76.9558 },
      });
      expect(moved.location).toEqual({ lat: 11.0168, lng: 76.9558, label: null });

      const read = await t.ok(routes.simulator.get, w.admin.token, { params });
      expect(read.location).toEqual(moved.location);

      const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
      for (const identifier of [sensor.identifier, nextIdentifier('AIS')]) {
        const failure = await t.fail(routes.simulator.get, w.admin.token, {
          params: { identifier },
        });
        expect(failure).toMatchObject({ status: 404, code: 'DEVICE_NOT_FOUND' });
      }
    });
  });

  describe('telemetry is evidence only while it is live', () => {
    const OFFLINE =
      'Device is offline. Check the power connection and network signal, then reload.';
    const STALE =
      'No data received from the device in the last 5 minutes. Keep it powered and reload.';

    it('fails the location check on a device that went offline three days ago', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const imei = tracker.identifier;
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      const id = ticket.id;
      await step(t, w.techA, id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'TRUCK',
        batteryVoltage: '24V',
      });
      await step(t, w.techA, id, 'GPS', 'IMEI', { imei });
      await step(t, w.techA, id, 'GPS', 'CONNECTIVITY');
      await step(t, w.techA, id, 'GPS', 'POWER_1');
      await sim(t, imei, { ignition: true });
      await step(t, w.techA, id, 'GPS', 'POWER_2');

      // The device still has its last GPS fix, at the city centre, from before it went dark.
      await sim(t, imei, { online: false });
      t.clock.advanceMinutes(3 * 24 * 60);
      const health = await t.ok(routes.tickets.deviceHealth, w.techA.token, { params: { id } });
      expect(health).toMatchObject({ online: false, location: { lat: CHENNAI.lat } });

      for (const body of [{}, { phone: CHENNAI }]) {
        const refused = await stepFails(t, w.techA, id, 'GPS', 'LOCATION', body);
        expect(refused).toMatchObject({ status: 422, code: 'CHECK_FAILED' });
        expect(failures(refused)).toEqual([OFFLINE]);
      }
      // Offline and nowhere near: both are said.
      const far = await stepFails(t, w.techA, id, 'GPS', 'LOCATION', { phone: FAR_FROM_CHENNAI });
      expect(failures(far)).toEqual([OFFLINE, expect.stringMatching(/km from your phone/)]);

      await sim(t, imei, { online: true });
      await step(t, w.techA, id, 'GPS', 'LOCATION', { phone: CHENNAI });
    });

    it('applies the same guard to every check, including a device that is online but silent', async () => {
      // A platform that still lists the device as connected while its last packet is old.
      class SilentGateway extends SimulatorGateway {
        silentSince: Date | null = null;

        override async getHealth(identifier: string) {
          const health = await super.getHealth(identifier);
          if (!health || !this.silentSince) return health;
          const lastPacketAt = this.silentSince.toISOString();
          const fuel = health.fuel ? { ...health.fuel, updatedAt: lastPacketAt } : null;
          return { ...health, lastPacketAt, fuel };
        }
      }
      let gateway: SilentGateway | undefined;
      const quiet = await createTestApp({
        makeGateway: (db, clock) => (gateway = new SilentGateway(db, clock)),
      });
      try {
        const world = await createWorld(quiet);
        const tech = world.techA;
        /** Run the step silent (must fail as stale), then live (must pass). */
        const staleThenLive = async (
          ticketId: number,
          workflow: 'GPS' | 'DASHCAM' | 'FUEL_SENSOR',
          key: Parameters<typeof step>[4],
          body: unknown = {},
        ) => {
          gateway!.silentSince = new Date(quiet.clock.now().getTime() - 6 * 60_000);
          const refused = await stepFails(quiet, tech, ticketId, workflow, key, body);
          expect(refused.code, key).toBe('CHECK_FAILED');
          expect(failures(refused), key).toEqual([STALE]);
          // Four and a half minutes is still fresh.
          gateway!.silentSince = new Date(quiet.clock.now().getTime() - 270_000);
          await step(quiet, tech, ticketId, workflow, key, body);
          gateway!.silentSince = null;
        };
        const vehicle = { vehicleType: 'TRUCK', batteryVoltage: '24V' };

        // A tracker with relay and fuel sensor: every tracker check there is.
        const tracker = await addDevice(quiet, { type: 'AIS', holder: tech });
        const sensor = await addDevice(quiet, { type: 'FUEL_SENSOR', holder: tech });
        const imei = tracker.identifier;
        const job = await raiseAndAccept(quiet, world, tech, {
          plan: 'FUEL_SENSOR',
          relayInstallation: true,
        });
        await step(quiet, tech, job.id, 'GPS', 'VEHICLE_TYPE', vehicle);
        await step(quiet, tech, job.id, 'GPS', 'IMEI', { imei });
        await staleThenLive(job.id, 'GPS', 'CONNECTIVITY');
        await staleThenLive(job.id, 'GPS', 'POWER_1');
        await sim(quiet, imei, { ignition: true });
        await staleThenLive(job.id, 'GPS', 'POWER_2');
        await staleThenLive(job.id, 'GPS', 'LOCATION', { phone: CHENNAI });
        await relayTest(quiet, tech, job.id, imei);
        await staleThenLive(job.id, 'GPS', 'RELAY', { engineCutConfirmed: true });
        await uploadAllPhotos(quiet, tech, job.id, 'GPS', 'FUEL_SENSOR');
        await step(quiet, tech, job.id, 'GPS', 'PHOTOS');

        await step(quiet, tech, job.id, 'FUEL_SENSOR', 'FUEL_BASIC', {
          sensorSerial: sensor.identifier,
          tankCapacityLitres: 300,
          tankShape: 'RECTANGULAR',
          tankHeightMm: 600,
        });
        await quiet.ok(routes.tickets.pairFuelSensor, tech.token, { params: { id: job.id } });
        await staleThenLive(job.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
        await step(quiet, tech, job.id, 'FUEL_SENSOR', 'FUEL_CALIBRATION', {
          points: [
            { litres: 0, raw: 300 },
            { litres: 300, raw: 3600 },
          ],
        });
        await staleThenLive(job.id, 'FUEL_SENSOR', 'FUEL_VERIFY', { confirmed: true });

        // A dashcam: the camera check.
        const dashcam = await addDevice(quiet, { type: 'DASHCAM', holder: tech });
        const camJob = await raiseAndAccept(quiet, world, tech, { plan: 'DASHCAM' });
        await step(quiet, tech, camJob.id, 'DASHCAM', 'VEHICLE_TYPE', vehicle);
        await step(quiet, tech, camJob.id, 'DASHCAM', 'IMEI', { imei: dashcam.identifier });
        await step(quiet, tech, camJob.id, 'DASHCAM', 'CONNECTIVITY');
        await step(quiet, tech, camJob.id, 'DASHCAM', 'POWER_1');
        await sim(quiet, dashcam.identifier, { ignition: true });
        await step(quiet, tech, camJob.id, 'DASHCAM', 'POWER_2');
        await staleThenLive(camJob.id, 'DASHCAM', 'CAMERA_CHECK', { angleConfirmed: true });
      } finally {
        await quiet.close();
      }
    });

    it('does not pass the camera check or the fuel checks on an offline device', async () => {
      const dashcam = await addDevice(t, { type: 'DASHCAM', holder: w.techB });
      const camJob = await raiseAndAccept(t, w, w.techB, { plan: 'DASHCAM' });
      await step(t, w.techB, camJob.id, 'DASHCAM', 'VEHICLE_TYPE', {
        vehicleType: 'BUS',
        batteryVoltage: '24V',
      });
      const bound = await step(t, w.techB, camJob.id, 'DASHCAM', 'IMEI', {
        imei: dashcam.identifier,
      });
      await passTrackerChecks(t, w.techB, bound, 'DASHCAM', dashcam.identifier);
      await sim(t, dashcam.identifier, { online: false });
      const camera = await stepFails(t, w.techB, camJob.id, 'DASHCAM', 'CAMERA_CHECK', {
        angleConfirmed: true,
      });
      expect(failures(camera)).toEqual([OFFLINE]);

      const tracker = await addDevice(t, { type: 'AIS', holder: w.techB });
      const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techB });
      const fuelJob = await raiseAndAccept(t, w, w.techB, { plan: 'FUEL_SENSOR' });
      await completeGpsWorkflow(t, w.techB, fuelJob, tracker.identifier);
      await step(t, w.techB, fuelJob.id, 'FUEL_SENSOR', 'FUEL_BASIC', {
        sensorSerial: sensor.identifier,
        tankCapacityLitres: 300,
        tankShape: 'RECTANGULAR',
        tankHeightMm: 600,
      });
      await t.ok(routes.tickets.pairFuelSensor, w.techB.token, { params: { id: fuelJob.id } });
      await sim(t, tracker.identifier, { online: false });
      const pairing = await stepFails(t, w.techB, fuelJob.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
      expect(failures(pairing)).toEqual([OFFLINE]);
      await sim(t, tracker.identifier, { online: true });
      await step(t, w.techB, fuelJob.id, 'FUEL_SENSOR', 'FUEL_PAIRING');
      await step(t, w.techB, fuelJob.id, 'FUEL_SENSOR', 'FUEL_CALIBRATION', {
        points: [
          { litres: 0, raw: 300 },
          { litres: 300, raw: 3600 },
        ],
      });
      // The level it reported before losing power is still on the platform. It proves nothing now.
      await sim(t, tracker.identifier, { online: false });
      t.clock.advanceMinutes(90);
      const verify = await stepFails(t, w.techB, fuelJob.id, 'FUEL_SENSOR', 'FUEL_VERIFY', {
        confirmed: true,
      });
      expect(failures(verify)).toEqual([OFFLINE]);
      await sim(t, tracker.identifier, { online: true });
      await step(t, w.techB, fuelJob.id, 'FUEL_SENSOR', 'FUEL_VERIFY', { confirmed: true });
    });
  });

  it('does not complete a step on a ticket that was cancelled while the device was being read', async () => {
    // A gateway that lets a cancel slip in between the technician's request and its answer.
    class SlowGateway extends SimulatorGateway {
      whileReading: (() => Promise<unknown>) | null = null;

      override async getHealth(identifier: string) {
        const health = await super.getHealth(identifier);
        const interruption = this.whileReading;
        this.whileReading = null;
        await interruption?.();
        return health;
      }
    }
    let gateway: SlowGateway | undefined;
    const slow = await createTestApp({
      makeGateway: (db, clock) => (gateway = new SlowGateway(db, clock)),
    });
    try {
      const world = await createWorld(slow);
      const tracker = await addDevice(slow, { type: 'AIS', holder: world.techA });
      const ticket = await raiseAndAccept(slow, world, world.techA, { plan: 'AIS' });
      await step(slow, world.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', {
        vehicleType: 'TRUCK',
        batteryVoltage: '24V',
      });
      await step(slow, world.techA, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });

      gateway!.whileReading = () =>
        slow.ok(routes.tickets.cancel, world.sales.token, {
          params: { id: ticket.id },
          body: { reason: 'Customer called it off' },
        });
      const failure = await stepFails(slow, world.techA, ticket.id, 'GPS', 'CONNECTIVITY');
      expect(failure).toMatchObject({ status: 409, code: 'INVALID_STATE' });

      const after = await slow.ok(routes.tickets.get, world.sales.token, {
        params: { id: ticket.id },
      });
      expect(after.status).toBe('CANCELLED');
      expect(findStep(after, 'GPS', 'CONNECTIVITY').status).toBe('AVAILABLE');
    } finally {
      await slow.close();
    }
  });

  it('finishes with the helper used by the other suites', async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techB });
    const ticket = await raiseAndAccept(t, w, w.techB, { plan: 'AIS', relayInstallation: true });
    const done = await completeGpsWorkflow(t, w.techB, ticket, tracker.identifier);
    expect(done.workflows[0]?.status).toBe('COMPLETED');
  });
});
