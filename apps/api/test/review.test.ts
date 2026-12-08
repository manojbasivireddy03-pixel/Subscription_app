import { type ReviewBody, routes, type TicketDetail } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import {
  approve,
  completeGpsWorkflow,
  findStep,
  PNG,
  raiseAndAccept,
  relayTest,
  sim,
  step,
  stepFails,
  stepStatuses,
  submit,
  upload,
} from './helpers/flows';
import { addDevice, createWorld, type Person, type World } from './helpers/world';

describe('review', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  /** A relay installation worked to the end and submitted. */
  async function submittedInstall(tech: Person): Promise<{ ticket: TicketDetail; imei: string }> {
    const tracker = await addDevice(t, { type: 'AIS', holder: tech });
    const ticket = await raiseAndAccept(t, w, tech, { plan: 'AIS', relayInstallation: true });
    await completeGpsWorkflow(t, tech, ticket, tracker.identifier);
    return { ticket: await submit(t, tech, ticket.id), imei: tracker.identifier };
  }

  const review = (who: Person, ticketId: number, body: ReviewBody) => ({
    ok: () => t.ok(routes.tickets.review, who.token, { params: { id: ticketId }, body }),
    fail: () => t.fail(routes.tickets.review, who.token, { params: { id: ticketId }, body }),
  });

  it('rejects from a chosen step: that step reopens, later ones lock, captured data stays', async () => {
    const { ticket, imei } = await submittedInstall(w.techA);

    const rework = await review(w.admin, ticket.id, {
      decision: 'REJECT',
      note: 'Ignition wire is on the wrong terminal. Redo the power checks.',
      reopenFrom: { workflow: 'GPS', step: 'POWER_2' },
    }).ok();

    expect(rework.status).toBe('REWORK');
    expect(rework.review).toMatchObject({
      decision: 'REJECT',
      note: 'Ignition wire is on the wrong terminal. Redo the power checks.',
      reviewerName: 'Admin Person',
    });
    expect(stepStatuses(rework, 'GPS')).toEqual([
      'COMPLETED',
      'COMPLETED',
      'COMPLETED',
      'COMPLETED',
      'AVAILABLE',
      'LOCKED',
      'LOCKED',
      'LOCKED',
    ]);
    const reopened = findStep(rework, 'GPS', 'POWER_2');
    expect(reopened.completedAt).toBeNull();
    expect(reopened.data).toHaveProperty('health');
    expect(findStep(rework, 'GPS', 'RELAY').data).toMatchObject({ engineCutConfirmed: true });
    expect(rework.photos).toHaveLength(6);
    expect(rework.events.at(-1)).toMatchObject({ type: 'REJECTED' });
    expect(rework.events.at(-1)?.message).toMatch(/Power check 2.*wrong terminal/);

    // The technician sees it under Open tickets with the note, and cannot skip ahead.
    const open = await t.ok(routes.me.tickets, w.techA.token, { query: { bucket: 'open' } });
    expect(open.items.find((item) => item.id === ticket.id)?.status).toBe('REWORK');
    expect((await stepFails(t, w.techA, ticket.id, 'GPS', 'PHOTOS')).code).toBe('STEP_LOCKED');
    expect(
      (await t.fail(routes.tickets.submit, w.techA.token, { params: { id: ticket.id } })).code,
    ).toBe('INVALID_STATE');

    // Redo from the reopened step. The ticket stays REWORK until it is submitted again.
    await sim(t, imei, { ignition: true });
    const redone = await step(t, w.techA, ticket.id, 'GPS', 'POWER_2');
    expect(redone.status).toBe('REWORK');
    await step(t, w.techA, ticket.id, 'GPS', 'LOCATION', {});
    // The relay test from before the rejection does not carry over: it has to be run again.
    const stale = await stepFails(t, w.techA, ticket.id, 'GPS', 'RELAY', {
      engineCutConfirmed: true,
    });
    expect(stale.code).toBe('CHECK_FAILED');
    expect(stale.details.failures).toEqual([expect.stringMatching(/Relay test is not complete/)]);
    await relayTest(t, w.techA, ticket.id, imei);
    await step(t, w.techA, ticket.id, 'GPS', 'RELAY', { engineCutConfirmed: true });
    await upload(t, w.techA, ticket.id, 'GPS', 'POWER_IGNITION', PNG);
    await step(t, w.techA, ticket.id, 'GPS', 'PHOTOS');

    const resubmitted = await submit(t, w.techA, ticket.id);
    expect(resubmitted.status).toBe('IN_REVIEW');
    expect(resubmitted.events.at(-1)?.message).toBe('Resubmitted after rework');

    const closed = await approve(t, w, ticket.id);
    expect(closed.status).toBe('CLOSED');
    expect(closed.review?.decision).toBe('APPROVE');
  });

  it('reopens the last photos step when no step is named', async () => {
    const { ticket } = await submittedInstall(w.techB);

    const rework = await review(w.admin, ticket.id, {
      decision: 'REJECT',
      note: 'Number plate photo is cropped',
    }).ok();

    expect(stepStatuses(rework, 'GPS')).toEqual([
      ...Array<string>(7).fill('COMPLETED'),
      'AVAILABLE',
    ]);
    await upload(t, w.techB, ticket.id, 'GPS', 'VEHICLE_NUMBER_PLATE', PNG);
    await step(t, w.techB, ticket.id, 'GPS', 'PHOTOS');
    expect((await submit(t, w.techB, ticket.id)).status).toBe('IN_REVIEW');
  });

  it('needs a note to reject, and a step that is part of the ticket', async () => {
    const { ticket } = await submittedInstall(w.techA);

    const noNote = await review(w.admin, ticket.id, { decision: 'REJECT' }).fail();
    expect(noNote.code).toBe('VALIDATION_ERROR');
    expect(noNote.details.fieldErrors).toHaveProperty('note');

    const wrongStep = await review(w.admin, ticket.id, {
      decision: 'REJECT',
      note: 'Check the camera',
      reopenFrom: { workflow: 'DASHCAM', step: 'CAMERA_CHECK' },
    }).fail();
    expect(wrongStep.code).toBe('VALIDATION_ERROR');
    expect(wrongStep.details.fieldErrors).toHaveProperty('reopenFrom');

    const after = await t.ok(routes.tickets.get, w.admin.token, { params: { id: ticket.id } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.review).toBeNull();
  });

  it('cannot reopen a step that was skipped', async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techA });
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS', relayInstallation: false });
    await completeGpsWorkflow(t, w.techA, ticket, tracker.identifier);
    await submit(t, w.techA, ticket.id);

    const failure = await review(w.admin, ticket.id, {
      decision: 'REJECT',
      note: 'Test the relay',
      reopenFrom: { workflow: 'GPS', step: 'RELAY' },
    }).fail();
    expect(failure.code).toBe('VALIDATION_ERROR');

    // Reopening an earlier step keeps the relay skipped on the way back through.
    await review(w.admin, ticket.id, {
      decision: 'REJECT',
      note: 'Recheck the location',
      reopenFrom: { workflow: 'GPS', step: 'LOCATION' },
    }).ok();
    const redone = await step(t, w.techA, ticket.id, 'GPS', 'LOCATION', {});
    expect(stepStatuses(redone, 'GPS').slice(-3)).toEqual(['COMPLETED', 'SKIPPED', 'AVAILABLE']);
  });

  it('only reviews tickets that are waiting for review', async () => {
    const ticket = await raiseAndAccept(t, w, w.techA, { plan: 'AIS' });
    const early = await review(w.admin, ticket.id, { decision: 'APPROVE' }).fail();
    expect(early).toMatchObject({ status: 409, code: 'INVALID_STATE' });

    const { ticket: submitted } = await submittedInstall(w.techA);
    await approve(t, w, submitted.id);
    const twice = await review(w.admin, submitted.id, { decision: 'APPROVE' }).fail();
    expect(twice.code).toBe('INVALID_STATE');
    expect((await review(w.admin, 77, { decision: 'APPROVE' }).fail()).code).toBe('NOT_FOUND');
  });

  it('is closed to sales and technicians', async () => {
    const { ticket } = await submittedInstall(w.techA);
    for (const who of [w.sales, w.techA]) {
      const failure = await review(who, ticket.id, { decision: 'APPROVE' }).fail();
      expect(failure).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    }
  });

  it('lists the review queue oldest submission first', async () => {
    const fresh = await createTestApp();
    try {
      const world = await createWorld(fresh);
      const submitInstall = async () => {
        const tracker = await addDevice(fresh, { type: 'AIS', holder: world.techA });
        const ticket = await raiseAndAccept(fresh, world, world.techA, { plan: 'AIS' });
        await completeGpsWorkflow(fresh, world.techA, ticket, tracker.identifier);
        return ticket;
      };
      const first = await submitInstall();
      const second = await submitInstall();
      // Submitted in the opposite order to how they were raised.
      await submit(fresh, world.techA, second.id);
      fresh.clock.advanceMinutes(30);
      await submit(fresh, world.techA, first.id);

      const queue = await fresh.ok(routes.tickets.list, world.admin.token, {
        query: { status: 'IN_REVIEW', sort: 'asc' },
      });
      expect(queue.items.map((item) => item.id)).toEqual([second.id, first.id]);
      expect(queue.total).toBe(2);
    } finally {
      await fresh.close();
    }
  });
});
