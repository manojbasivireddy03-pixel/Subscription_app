import { type DeviceHealth, routes, type TicketDetail } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SimulatorGateway } from '../src/gateway/simulator';
import { createTestApp, type TestApp } from './helpers/app';
import {
  CHENNAI,
  findStep,
  raiseAndAccept,
  relay,
  relayTest,
  sim,
  step,
  stepFails,
  submit,
  uploadAllPhotos,
} from './helpers/flows';
import { addDevice, createWorld, type Person, type World } from './helpers/world';

const NOT_DONE = /Relay test is not complete/;

/** A relay installation worked up to the relay check, parked with the key off. */
async function atRelayStep(t: TestApp, w: World, tech: Person) {
  const tracker = await addDevice(t, { type: 'AIS', holder: tech });
  const imei = tracker.identifier;
  const ticket = await raiseAndAccept(t, w, tech, { plan: 'AIS', relayInstallation: true });
  await step(t, tech, ticket.id, 'GPS', 'VEHICLE_TYPE', {
    vehicleType: 'TRUCK',
    batteryVoltage: '24V',
  });
  await step(t, tech, ticket.id, 'GPS', 'IMEI', { imei });
  await step(t, tech, ticket.id, 'GPS', 'CONNECTIVITY');
  await step(t, tech, ticket.id, 'GPS', 'POWER_1');
  await sim(t, imei, { ignition: true });
  await step(t, tech, ticket.id, 'GPS', 'POWER_2');
  await step(t, tech, ticket.id, 'GPS', 'LOCATION', { phone: CHENNAI });
  await sim(t, imei, { ignition: false });
  return { ticket, id: ticket.id, imei };
}

describe('relay', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const failures = (failure: { details: Record<string, unknown> }) =>
    failure.details.failures as string[];
  const completeRelay = (tech: Person, id: number) =>
    step(t, tech, id, 'GPS', 'RELAY', { engineCutConfirmed: true });
  const relayFails = (tech: Person, id: number) =>
    stepFails(t, tech, id, 'GPS', 'RELAY', { engineCutConfirmed: true });
  const health = (who: Person, id: number) =>
    t.ok(routes.tickets.deviceHealth, who.token, { params: { id } });
  /** What the device itself reports, read past any ticket. */
  const deviceRelay = async (imei: string) => (await t.ctx.gateway.getHealth(imei))?.relay;
  const cancel = (id: number) =>
    t.ok(routes.tickets.cancel, w.sales.token, {
      params: { id },
      body: { reason: 'Customer called it off' },
    });
  const send = (who: Person, id: number, command: 'IMMOBILISE' | 'MOBILISE') =>
    t.send(routes.tickets.relayCommand, who.token, { params: { id }, body: { command } });

  describe('the relay check', () => {
    it('does not count a test the device passed before this ticket reached its relay step', async () => {
      const { id, imei } = await atRelayStep(t, w, w.techA);
      // The device has a passed test in its past: some earlier job, or the workshop bench.
      await t.ctx.gateway.sendRelayCommand(imei, 'IMMOBILISE');
      await t.ctx.gateway.sendRelayCommand(imei, 'MOBILISE');
      expect(await deviceRelay(imei)).toMatchObject({ state: 'NORMAL', testPassed: true });

      // On the ticket the test reads as not passed, and the step is refused.
      expect((await health(w.techA, id)).relay).toMatchObject({
        state: 'NORMAL',
        testPassed: false,
      });
      const refused = await relayFails(w.techA, id);
      expect(refused).toMatchObject({ status: 422, code: 'CHECK_FAILED' });
      expect(failures(refused)).toEqual([expect.stringMatching(NOT_DONE)]);
    });

    it('needs the immobilise and the restore, in that order, both through this ticket', async () => {
      const { id, imei } = await atRelayStep(t, w, w.techA);

      // A restore on its own proves nothing.
      expect((await relay(t, w.techA, id, 'MOBILISE')).relay?.testPassed).toBe(false);
      expect(failures(await relayFails(w.techA, id))).toEqual([expect.stringMatching(NOT_DONE)]);

      const cut = await relay(t, w.techA, id, 'IMMOBILISE');
      expect(cut.relay).toMatchObject({ state: 'IMMOBILISED', testPassed: false });
      expect(failures(await relayFails(w.techA, id))).toEqual([
        expect.stringMatching(/still immobilised/),
      ]);
      // Restored behind the ticket's back (not through it): the vehicle is fine, the test is not done.
      await t.ctx.gateway.sendRelayCommand(imei, 'MOBILISE');
      expect(failures(await relayFails(w.techA, id))).toEqual([expect.stringMatching(NOT_DONE)]);

      t.clock.advanceMinutes(1);
      const immobilisedAt = t.clock.now().toISOString();
      await relay(t, w.techA, id, 'IMMOBILISE');
      t.clock.advanceMinutes(2);
      const restored = await relay(t, w.techA, id, 'MOBILISE');
      expect(restored.relay).toMatchObject({ state: 'NORMAL', testPassed: true });

      const done = await completeRelay(w.techA, id);
      const evidence = findStep(done, 'GPS', 'RELAY').data;
      expect(evidence).toMatchObject({
        engineCutConfirmed: true,
        relayCommands: { immobilisedAt, restoredAt: t.clock.now().toISOString() },
      });
      expect((evidence?.health as DeviceHealth).relay).toMatchObject({
        state: 'NORMAL',
        testPassed: true,
      });
      // Once the step is done the ticket keeps reporting the test as passed.
      expect((await health(w.sales, id)).relay?.testPassed).toBe(true);
    });

    it('has to be earned again when a reviewer reopens it', async () => {
      const { ticket, id, imei } = await atRelayStep(t, w, w.techB);
      await relayTest(t, w.techB, id, imei);
      await completeRelay(w.techB, id);
      await uploadAllPhotos(t, w.techB, id, 'GPS', ticket.plan);
      await step(t, w.techB, id, 'GPS', 'PHOTOS');
      await submit(t, w.techB, id);

      const rework = await t.ok(routes.tickets.review, w.admin.token, {
        params: { id },
        body: {
          decision: 'REJECT',
          note: 'Relay harness looks loose in the photo. Test it again.',
          reopenFrom: { workflow: 'GPS', step: 'RELAY' },
        },
      });
      // What was captured stays for the technician to see...
      expect(findStep(rework, 'GPS', 'RELAY')).toMatchObject({
        status: 'AVAILABLE',
        data: { engineCutConfirmed: true, relayCommands: { immobilisedAt: expect.any(String) } },
      });
      // ...but it no longer passes the check: no command has been sent since the step reopened.
      expect((await health(w.techB, id)).relay?.testPassed).toBe(false);
      expect((await deviceRelay(imei))?.testPassed).toBe(true);
      expect(failures(await relayFails(w.techB, id))).toEqual([expect.stringMatching(NOT_DONE)]);

      await relayTest(t, w.techB, id, imei);
      const redone = await completeRelay(w.techB, id);
      expect(findStep(redone, 'GPS', 'RELAY').status).toBe('COMPLETED');
    });

    it('fails on a device that has gone quiet, however good its last word was', async () => {
      const { id, imei } = await atRelayStep(t, w, w.techA);
      await relayTest(t, w.techA, id, imei);
      await sim(t, imei, { online: false });
      t.clock.advanceMinutes(60 * 24 * 3);

      const refused = await relayFails(w.techA, id);
      expect(failures(refused)).toEqual([
        'Device is offline. Check the power connection and network signal, then reload.',
      ]);
      await sim(t, imei, { online: true });
      await completeRelay(w.techA, id);
    });
  });

  describe('immobilised vehicles', () => {
    it('are restored when the ticket is cancelled, and the timeline says so', async () => {
      const { id, imei } = await atRelayStep(t, w, w.techA);
      await relay(t, w.techA, id, 'IMMOBILISE');
      expect((await deviceRelay(imei))?.state).toBe('IMMOBILISED');

      const cancelled = await cancel(id);
      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.events.slice(-2)).toMatchObject([
        { type: 'CANCELLED', message: 'Cancelled: Customer called it off' },
        {
          type: 'CANCELLED',
          message: `Vehicle restored: it was immobilised through ${imei}, so a restore command was sent`,
        },
      ]);
      expect(await deviceRelay(imei)).toMatchObject({ state: 'NORMAL', lastCommand: 'MOBILISE' });
    });

    it('are left alone by a cancel when they are not immobilised', async () => {
      const { id, imei } = await atRelayStep(t, w, w.techA);
      const before = await deviceRelay(imei);
      const cancelled = await cancel(id);
      expect(cancelled.events.filter((event) => event.type === 'CANCELLED')).toHaveLength(1);
      expect(await deviceRelay(imei)).toEqual(before);
    });

    it('stay on record as immobilised when the restore cannot reach the device, and the assignee can restore later', async () => {
      const { id, imei } = await atRelayStep(t, w, w.techA);
      await relay(t, w.techA, id, 'IMMOBILISE');
      await sim(t, imei, { online: false });

      // The cancel goes through all the same.
      const cancelled = await cancel(id);
      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.events.at(-1)?.message).toBe(
        `Vehicle is still immobilised: the restore command did not reach ${imei}. The assigned technician can still send it once the device is back online`,
      );
      expect((await deviceRelay(imei))?.state).toBe('IMMOBILISED');

      // The ticket is closed to everything else, but never to bringing the vehicle back.
      expect((await relayFails(w.techA, id)).code).toBe('INVALID_STATE');
      expect((await send(w.techA, id, 'IMMOBILISE')).status).toBe(409);
      expect((await send(w.techB, id, 'MOBILISE')).status).toBe(403);
      expect((await send(w.sales, id, 'MOBILISE')).status).toBe(403);
      const unreachable = await send(w.techA, id, 'MOBILISE');
      expect(unreachable.status).toBe(422);
      expect(JSON.stringify(unreachable.body)).toMatch(/Device is offline/);

      await sim(t, imei, { online: true });
      const restored = await relay(t, w.techA, id, 'MOBILISE');
      expect(restored.relay?.state).toBe('NORMAL');
      // Restored: the ticket is closed again to relay commands of any kind.
      expect((await send(w.techA, id, 'MOBILISE')).status).toBe(409);
    });

    it('can be restored by the assignee whatever the step or the ticket state', async () => {
      const { ticket, id, imei } = await atRelayStep(t, w, w.techB);
      await relayTest(t, w.techB, id, imei);
      await completeRelay(w.techB, id);
      // The relay step is done. Restoring a vehicle that is not immobilised is still refused...
      const notNeeded = await send(w.techB, id, 'MOBILISE');
      expect(notNeeded.status).toBe(409);
      // ...but if the relay cuts in again (a stray command, a fault), the way back is open.
      await t.ctx.gateway.sendRelayCommand(imei, 'IMMOBILISE');
      expect((await relay(t, w.techB, id, 'MOBILISE')).relay?.state).toBe('NORMAL');

      await uploadAllPhotos(t, w.techB, id, 'GPS', ticket.plan);
      await step(t, w.techB, id, 'GPS', 'PHOTOS');
      const inReview: TicketDetail = await submit(t, w.techB, id);
      expect(inReview.status).toBe('IN_REVIEW');
      await t.ctx.gateway.sendRelayCommand(imei, 'IMMOBILISE');
      expect((await send(w.techA, id, 'MOBILISE')).status).toBe(403);
      expect((await relay(t, w.techB, id, 'MOBILISE')).relay?.state).toBe('NORMAL');
      // None of this reopened or re-judged the completed relay step.
      const after = await t.ok(routes.tickets.get, w.admin.token, { params: { id } });
      expect(findStep(after, 'GPS', 'RELAY').status).toBe('COMPLETED');
    });
  });

  it('cancels all the same when the gateway fails outright during the restore', async () => {
    class FailingRestore extends SimulatorGateway {
      failing = false;

      override sendRelayCommand(identifier: string, command: 'IMMOBILISE' | 'MOBILISE') {
        if (this.failing) return Promise.reject(new Error('platform timed out'));
        return super.sendRelayCommand(identifier, command);
      }
    }
    let gateway: FailingRestore | undefined;
    const flaky = await createTestApp({
      makeGateway: (db, clock) => (gateway = new FailingRestore(db, clock)),
    });
    try {
      const world = await createWorld(flaky);
      const { id, imei } = await atRelayStep(flaky, world, world.techA);
      await relay(flaky, world.techA, id, 'IMMOBILISE');
      gateway!.failing = true;

      const cancelled = await flaky.ok(routes.tickets.cancel, world.admin.token, {
        params: { id },
        body: { reason: 'Vehicle sold' },
      });
      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.events.at(-1)?.message).toMatch(
        new RegExp(`^Vehicle is still immobilised: the restore command did not reach ${imei}`),
      );
      gateway!.failing = false;
      expect((await relay(flaky, world.techA, id, 'MOBILISE')).relay?.state).toBe('NORMAL');
    } finally {
      await flaky.close();
    }
  });
});
