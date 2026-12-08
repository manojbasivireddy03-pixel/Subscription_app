import { routes, type SimulatorPatch } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tickets } from '../src/db/schema';
import { type ApiFailure, createTestApp, type TestApp } from './helpers/app';
import { approve, completeGpsWorkflow, raiseAndAccept, step, submit } from './helpers/flows';
import {
  addDevice,
  createWorld,
  nextIdentifier,
  nextVehicleNumber,
  type Person,
  type World,
} from './helpers/world';

/** Who may reach the simulator over HTTP, under each `SIMULATOR_CONTROLS` setting. */
describe('simulator controls', () => {
  const PATCH: SimulatorPatch = { ignition: true };

  async function appWith(controls: 'all' | 'staff' | 'off') {
    const t = await createTestApp({ env: { SIMULATOR_CONTROLS: controls } });
    return { t, w: await createWorld(t) };
  }

  /** Both simulator routes, as one person on one device. */
  function simulator(t: TestApp, who: Person, identifier: string) {
    const params = { identifier };
    return {
      read: () => t.send(routes.simulator.get, who.token, { params }),
      patch: () => t.send(routes.simulator.patch, who.token, { params, body: PATCH }),
    };
  }
  async function expectBoth(
    t: TestApp,
    who: Person,
    identifier: string,
    expected: number | Partial<ApiFailure>,
  ) {
    const { read, patch } = simulator(t, who, identifier);
    for (const answer of [await read(), await patch()]) {
      if (typeof expected === 'number') {
        expect(answer.status, JSON.stringify(answer.body)).toBe(expected);
      } else {
        const { error } = answer.body as { error: ApiFailure };
        expect({ ...error, status: answer.status }).toMatchObject(expected);
      }
    }
  }

  const VEHICLE = { vehicleType: 'TRUCK', batteryVoltage: '24V' };
  const FORBIDDEN = { status: 403, code: 'FORBIDDEN' } as const;

  describe('all (the default outside production)', () => {
    let t: TestApp;
    let w: World;

    beforeAll(async () => {
      ({ t, w } = await appWith('all'));
    });
    afterAll(() => t.close());

    /** A job techA is working on, with its tracker bound by the IMEI step. */
    async function jobWithTracker() {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', VEHICLE);
      await step(t, w.techA, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });
      return { ticket, imei: tracker.identifier };
    }

    it('lets staff read and patch any device', async () => {
      const inStock = await addDevice(t, { type: 'AIS' });
      const held = await addDevice(t, { type: 'DASHCAM', holder: w.techB });
      for (const staff of [w.sales, w.admin]) {
        await expectBoth(t, staff, inStock.identifier, 200);
        await expectBoth(t, staff, held.identifier, 200);
      }
      // As typed on a label: lower case, with spaces.
      const spaced = held.identifier.replace(/(\d{5})/g, '$1 ').toLowerCase();
      await expectBoth(t, w.admin, spaced, 200);
    });

    it('lets a technician read and patch the tracker bound to a ticket they are working on', async () => {
      const { ticket, imei } = await jobWithTracker();
      await expectBoth(t, w.techA, imei, 200);
      const health = await t.ok(routes.tickets.deviceHealth, w.techA.token, {
        params: { id: ticket.id },
      });
      expect(health.ignition).toBe(true);
    });

    it('keeps every other device away from a technician', async () => {
      const { imei } = await jobWithTracker();
      const ownButUnbound = await addDevice(t, { type: 'AIS', holder: w.techA });
      const someoneElses = await addDevice(t, { type: 'AIS', holder: w.techB });
      const inStock = await addDevice(t, { type: 'AIS' });

      // Another technician's job, a device merely in their own van, anybody else's stock.
      await expectBoth(t, w.techB, imei, FORBIDDEN);
      await expectBoth(t, w.techA, ownButUnbound.identifier, FORBIDDEN);
      await expectBoth(t, w.techA, someoneElses.identifier, FORBIDDEN);
      await expectBoth(t, w.techA, inStock.identifier, FORBIDDEN);
      // An identifier that does not exist gets the same answer: nothing is given away.
      await expectBoth(t, w.techA, nextIdentifier('AIS'), FORBIDDEN);
      // Nothing was changed along the way.
      const untouched = await t.ok(routes.simulator.get, w.admin.token, {
        params: { identifier: someoneElses.identifier },
      });
      expect(untouched.ignition).toBe(false);
    });

    it('stops with the ticket: not after submit, close or cancel', async () => {
      const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
      const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
      await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
      await expectBoth(t, w.techA, tracker.identifier, 200);

      await submit(t, w.techA, ticket.id);
      await expectBoth(t, w.techA, tracker.identifier, FORBIDDEN);
      await approve(t, w, ticket.id);
      await expectBoth(t, w.techA, tracker.identifier, FORBIDDEN);

      const { ticket: other, imei } = await jobWithTracker();
      await t.ok(routes.tickets.cancel, w.admin.token, {
        params: { id: other.id },
        body: { reason: 'Customer postponed' },
      });
      await expectBoth(t, w.techA, imei, FORBIDDEN);
    });

    it('covers the device already on the vehicle of a service ticket, but only a real one', async () => {
      const installed = await addDevice(t, { type: 'NON_AIS', holder: w.techB });
      const vehicleNumber = nextVehicleNumber();
      const install = await raiseAndAccept(t, w, w.techB, { plan: 'NON_AIS', vehicleNumber });
      await completeGpsWorkflow(t, w.techB, install, installed.identifier);
      await submit(t, w.techB, install.id);
      await approve(t, w, install.id);

      const service = await raiseAndAccept(t, w, w.techA, {
        type: 'SERVICE',
        plan: 'NON_AIS',
        vehicleNumber,
        existingDeviceIdentifier: installed.identifier,
      });
      await expectBoth(t, w.techA, installed.identifier, 200);
      await expectBoth(t, w.techB, installed.identifier, FORBIDDEN);

      // A ticket that names a device inventory does not place on its vehicle opens nothing.
      const elsewhere = await addDevice(t, { type: 'NON_AIS', holder: w.techB });
      await t.ctx.db
        .update(tickets)
        .set({ existingDeviceIdentifier: elsewhere.identifier })
        .where(eq(tickets.id, service.id));
      await expectBoth(t, w.techA, elsewhere.identifier, FORBIDDEN);
    });

    it('still answers DEVICE_NOT_FOUND to staff for something that reports no telemetry', async () => {
      const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techA });
      await expectBoth(t, w.admin, sensor.identifier, { status: 404, code: 'DEVICE_NOT_FOUND' });
    });
  });

  describe('staff', () => {
    it('keeps technicians out, even from the tracker of their own job', async () => {
      const { t, w } = await appWith('staff');
      try {
        const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
        const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
        await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', VEHICLE);
        await step(t, w.techA, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });

        await expectBoth(t, w.techA, tracker.identifier, FORBIDDEN);
        await expectBoth(t, w.admin, tracker.identifier, 200);
        await expectBoth(t, w.sales, tracker.identifier, 200);
        expect(await t.ok(routes.config.get, null)).toMatchObject({
          simulator: true,
          simulatorControls: 'staff',
        });
      } finally {
        await t.close();
      }
    });
  });

  describe('off (the default in production)', () => {
    it('answers NOT_FOUND to everyone, whatever they ask for', async () => {
      const { t, w } = await appWith('off');
      try {
        const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
        const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
        await step(t, w.techA, ticket.id, 'GPS', 'VEHICLE_TYPE', VEHICLE);
        await step(t, w.techA, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });

        const gone = { status: 404, code: 'NOT_FOUND' } as const;
        for (const who of [w.techA, w.sales, w.admin]) {
          await expectBoth(t, who, tracker.identifier, gone);
          await expectBoth(t, who, nextIdentifier('AIS'), gone);
        }
        // The route still wants a session, like any other.
        expect(
          (await t.send(routes.simulator.get, null, { params: { identifier: 'x' } })).status,
        ).toBe(401);
        expect(await t.ok(routes.config.get, null)).toMatchObject({
          simulator: true,
          simulatorControls: 'off',
        });
        // The gateway itself is unaffected: the workflow still reads the simulated device.
        await step(t, w.techA, ticket.id, 'GPS', 'CONNECTIVITY');
      } finally {
        await t.close();
      }
    });
  });
});
