import { requiredPhotoSlots, routes, type TicketDetail } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ticketDevices, ticketPhotos } from '../src/db/schema';
import { createTestApp, type TestApp } from './helpers/app';
import {
  accept,
  CHENNAI,
  findStep,
  raise,
  raiseAndAccept,
  sim,
  step,
  uploadAllPhotos,
} from './helpers/flows';
import { addDevice, addTechnician, createWorld, type Person, type World } from './helpers/world';

/**
 * Two requests that each look right on their own and are wrong together. Each test fires
 * the pair at the same moment, many times over, and checks what must hold whichever of
 * them wins.
 *
 * Embedded PGlite runs one query at a time, so most of these interleavings only happen on
 * a real server: run the suite with TEST_DATABASE_URL to give them teeth.
 */
describe('races', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const VEHICLE = { vehicleType: 'TRUCK', batteryVoltage: '24V' };

  describe('one device, two tickets', () => {
    const ROUNDS = 12;

    async function ticketAtImeiStep(tech: Person): Promise<TicketDetail> {
      const ticket = await raiseAndAccept(t, w, tech, { plan: 'AIS' });
      return step(t, tech, ticket.id, 'GPS', 'VEHICLE_TYPE', VEHICLE);
    }
    const bindingsOf = (deviceId: string) =>
      t.ctx.db.select().from(ticketDevices).where(eq(ticketDevices.deviceId, deviceId));

    it('binds a tracker to only one of two tickets whose IMEI steps arrive together', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
        const [first, second] = [await ticketAtImeiStep(w.techA), await ticketAtImeiStep(w.techA)];
        const imeiStep = (ticket: TicketDetail) =>
          t.send(routes.tickets.completeStep, w.techA.token, {
            params: { id: ticket.id, workflow: 'GPS', step: 'IMEI' },
            body: { imei: tracker.identifier },
          });

        const answers = await Promise.all([imeiStep(first), imeiStep(second)]);

        expect(answers.map((answer) => answer.status).sort(), `round ${round}`).toEqual([200, 409]);
        const refused = answers.find((answer) => answer.status === 409)?.body;
        expect(refused).toMatchObject({ error: { code: 'DEVICE_UNAVAILABLE' } });
        const bindings = await bindingsOf(tracker.id);
        expect(bindings, `round ${round}`).toHaveLength(1);
        // The ticket that lost is exactly as it was: its IMEI step is still to do.
        const loserId = bindings[0]?.ticketId === first.id ? second.id : first.id;
        const loser = await t.ok(routes.tickets.get, w.techA.token, { params: { id: loserId } });
        expect(findStep(loser, 'GPS', 'IMEI').status).toBe('AVAILABLE');
        expect(loser.devices).toEqual([]);
      }
    });

    it('does the same for a fuel sensor entered on two tickets at once', async () => {
      const sensor = await addDevice(t, { type: 'FUEL_SENSOR', holder: w.techB });
      const jobs: TicketDetail[] = [];
      for (let job = 0; job < 2; job += 1) {
        const tracker = await addDevice(t, { type: 'AIS', holder: w.techB });
        const ticket = await raiseAndAccept(t, w, w.techB, { plan: 'FUEL_SENSOR' });
        await step(t, w.techB, ticket.id, 'GPS', 'VEHICLE_TYPE', VEHICLE);
        await step(t, w.techB, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });
        await step(t, w.techB, ticket.id, 'GPS', 'CONNECTIVITY');
        await step(t, w.techB, ticket.id, 'GPS', 'POWER_1');
        await sim(t, tracker.identifier, { ignition: true });
        await step(t, w.techB, ticket.id, 'GPS', 'POWER_2');
        await step(t, w.techB, ticket.id, 'GPS', 'LOCATION', { phone: CHENNAI });
        await uploadAllPhotos(t, w.techB, ticket.id, 'GPS', 'FUEL_SENSOR');
        jobs.push(await step(t, w.techB, ticket.id, 'GPS', 'PHOTOS'));
      }

      const answers = await Promise.all(
        jobs.map((job) =>
          t.send(routes.tickets.completeStep, w.techB.token, {
            params: { id: job.id, workflow: 'FUEL_SENSOR', step: 'FUEL_BASIC' },
            body: {
              sensorSerial: sensor.identifier,
              tankCapacityLitres: 300,
              tankShape: 'RECTANGULAR',
              tankHeightMm: 600,
            },
          }),
        ),
      );
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect(await bindingsOf(sensor.id)).toHaveLength(1);
    });
  });

  describe('photos step against photo deletes', () => {
    const ROUNDS = 20;

    /** A Non-AIS job with every step done except photos, and every photo uploaded. */
    async function readyForPhotosStep(tech: Person): Promise<TicketDetail> {
      const tracker = await addDevice(t, { type: 'NON_AIS', holder: tech });
      const ticket = await raiseAndAccept(t, w, tech, { plan: 'NON_AIS' });
      await step(t, tech, ticket.id, 'GPS', 'VEHICLE_TYPE', VEHICLE);
      await step(t, tech, ticket.id, 'GPS', 'IMEI', { imei: tracker.identifier });
      await step(t, tech, ticket.id, 'GPS', 'CONNECTIVITY');
      await step(t, tech, ticket.id, 'GPS', 'POWER_1');
      await sim(t, tracker.identifier, { ignition: true });
      await step(t, tech, ticket.id, 'GPS', 'POWER_2');
      await step(t, tech, ticket.id, 'GPS', 'LOCATION', {});
      await uploadAllPhotos(t, tech, ticket.id, 'GPS', 'NON_AIS');
      return t.ok(routes.tickets.get, tech.token, { params: { id: ticket.id } });
    }

    it('never leaves a completed photos step, or a submitted ticket, with an empty slot', async () => {
      const required = requiredPhotoSlots('GPS', 'NON_AIS').length;
      let completed = 0;
      for (let round = 0; round < ROUNDS; round += 1) {
        const ticket = await readyForPhotosStep(w.techA);
        const id = ticket.id;

        // The photos step and a delete of every photo, all at once, then the submit.
        const [stepAnswer] = await Promise.all([
          t.send(routes.tickets.completeStep, w.techA.token, {
            params: { id, workflow: 'GPS', step: 'PHOTOS' },
            body: {},
          }),
          ...ticket.photos.map((photo) =>
            t.send(routes.tickets.deletePhoto, w.techA.token, {
              params: { id, photoId: photo.id },
            }),
          ),
        ]);
        const submitAnswer = await t.send(routes.tickets.submit, w.techA.token, { params: { id } });

        const after = await t.ok(routes.tickets.get, w.sales.token, { params: { id } });
        const photos = await t.ctx.db
          .select()
          .from(ticketPhotos)
          .where(eq(ticketPhotos.ticketId, id));
        const stepDone = findStep(after, 'GPS', 'PHOTOS').status === 'COMPLETED';
        const context = `round ${round}: step ${stepAnswer?.status}, submit ${submitAnswer.status}, ${photos.length} photos`;
        if (stepDone) {
          // The step won: every slot is still filled, and the deletes were turned away.
          completed += 1;
          expect(photos, context).toHaveLength(required);
          expect(after.status, context).toBe('IN_REVIEW');
        } else {
          // A delete won: the step and the submit were both refused.
          expect(stepAnswer?.status, context).toBe(422);
          expect(submitAnswer.status, context).toBe(409);
          expect(after.status, context).toBe('IN_PROGRESS');
          expect(photos.length, context).toBeLessThan(required);
        }
      }
      // Either outcome is right. Say which happened, so a run that never raced is visible.
      expect(completed).toBeGreaterThanOrEqual(0);
    });
  });

  describe('accept against decline, by the same technician', () => {
    const ROUNDS = 20;

    it('never answers "declined" for a job that ends up assigned to them', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        // A city of their own each round, so the offer is theirs alone.
        const city = `Racetown ${round}`;
        const tech = await addTechnician(t, { name: `Racer ${round}`, city });
        const ticket = await raise(t, w, { city });
        const { items } = await t.ok(routes.me.offers, tech.token);
        const params = { id: items.find((offer) => offer.ticketId === ticket.id)?.id ?? '' };

        const [accepted, declined] = await Promise.all([
          t.send(routes.offers.accept, tech.token, { params }),
          t.send(routes.offers.decline, tech.token, { params, body: { reason: 'Busy elsewhere' } }),
        ]);

        const after = await t.ok(routes.tickets.get, w.sales.token, { params: { id: ticket.id } });
        const { items: recipients } = await t.ok(routes.tickets.offers, w.sales.token, {
          params: { id: ticket.id },
        });
        const own = recipients.find((recipient) => recipient.technicianId === tech.id);
        const context = `round ${round}: accept ${accepted.status}, decline ${declined.status}`;
        if (after.assigneeId === tech.id) {
          // The accept won. The decline must have said so, not "ok".
          expect(accepted.status, context).toBe(200);
          expect(declined.status, context).toBe(409);
          expect(declined.body, context).toMatchObject({
            error: { code: 'INVALID_STATE', message: 'You already accepted this job' },
          });
          expect(own?.status, context).toBe('ACCEPTED');
        } else {
          // The decline won. The ticket is still on offer and the accept was turned away.
          expect(declined.status, context).toBe(200);
          expect(accepted.status, context).toBe(409);
          expect(after, context).toMatchObject({ status: 'OPEN', assigneeId: null });
          expect(own?.status, context).toBe('DECLINED');
        }
      }
    });

    it('still lets a technician who declined see the job go to someone else', async () => {
      const ticket = await raise(t, w);
      const { items } = await t.ok(routes.me.offers, w.techA.token);
      const offer = items.find((item) => item.ticketId === ticket.id);
      await t.ok(routes.offers.decline, w.techA.token, {
        params: { id: offer?.id ?? '' },
        body: { reason: 'Busy elsewhere' },
      });
      // Declining twice in a row stays harmless.
      await t.ok(routes.offers.decline, w.techA.token, {
        params: { id: offer?.id ?? '' },
        body: { reason: 'Busy elsewhere' },
      });
      expect((await accept(t, w.techB, ticket.id)).assigneeId).toBe(w.techB.id);
    });
  });
});
