import type { DeviceType, ReviewBody, TicketDetail } from '@fsm/contract';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { invalidState } from '../../core/errors';
import {
  type DeviceRow,
  devices,
  sales,
  subscriptions,
  ticketReviews,
  type TicketRow,
  tickets,
} from '../../db/schema';
import { notify } from '../notifications/service';
import {
  notifyInventoryChanged,
  notifyReviewChanged,
  notifyTicketUpdated,
} from '../realtime/notify';
import { requireTicket } from '../tickets/access';
import { buildTicketDetail } from '../tickets/detail';
import { activateSubscriptionOfTicket } from '../subscriptions/lifecycle';
import { recordEvent } from '../tickets/timeline';
import { boundDevices, isInstalledOnVehicle } from '../workflow/devices';
import { reopenSteps, stepName } from '../workflow/engine';

type Review = z.output<typeof ReviewBody>;

const NOT_IN_REVIEW = 'Only a ticket that is waiting for review can be approved or rejected';

const TRACKERS: readonly DeviceType[] = ['AIS', 'NON_AIS', 'AIS_4G'];

/**
 * Hardware of the same class replaces each other: any tracker for a tracker, sensor for
 * sensor. A dashcam is its own class, since a vehicle can carry a tracker and a dashcam.
 */
const hardwareClass = (type: DeviceType): 'TRACKER' | DeviceType =>
  TRACKERS.includes(type) ? 'TRACKER' : type;

async function setStatus(
  tx: Ctx,
  ticketId: number,
  status: 'CLOSED' | 'REWORK',
): Promise<TicketRow> {
  const now = tx.clock.now();
  const [updated] = await tx.db
    .update(tickets)
    .set({ status, updatedAt: now, ...(status === 'CLOSED' ? { closedAt: now } : {}) })
    .where(and(eq(tickets.id, ticketId), eq(tickets.status, 'IN_REVIEW')))
    .returning();
  // Zero rows: another reviewer decided this ticket a moment ago.
  if (!updated) throw invalidState(NOT_IN_REVIEW);
  return updated;
}

/**
 * Approval hands the fitted hardware over to the vehicle, so it must still be the
 * technician's to hand over (in their inventory), or already be on this vehicle. Anything
 * else (another technician's device, one on another vehicle, one reported lost) stops the
 * approval: the reviewer sends the job back to the step that bound it.
 */
function assertStillFitted(ticket: TicketRow, fitted: DeviceRow[]): void {
  const stray = fitted.find(
    (device) =>
      !isInstalledOnVehicle(device, ticket) &&
      !(device.status === 'WITH_TECHNICIAN' && device.holderId === ticket.assigneeId),
  );
  if (!stray) return;
  throw invalidState(
    `Device ${stray.identifier} is no longer with the technician or on ${ticket.vehicleNumber}, so it cannot be activated. Send the ticket back from the step where the device was entered.`,
  );
}

/** The devices fitted on this ticket are now live on the vehicle. */
async function markInstalled(tx: Ctx, ticket: TicketRow, fitted: DeviceRow[]): Promise<void> {
  if (fitted.length === 0) return;
  await tx.db
    .update(devices)
    .set({
      status: 'INSTALLED',
      holderId: null,
      vehicleNumber: ticket.vehicleNumber,
      ticketId: ticket.id,
      updatedAt: tx.clock.now(),
    })
    .where(
      inArray(
        devices.id,
        fitted.map((device) => device.id),
      ),
    );
}

/**
 * After a service visit, hardware that was on the vehicle but is no longer the device bound
 * to the ticket was pulled out and replaced: mark it FAULTY. Returns the retired devices.
 * "On the vehicle" is what inventory says, never what the ticket named.
 */
async function retireReplaced(
  tx: Ctx,
  ticket: TicketRow,
  fitted: DeviceRow[],
): Promise<DeviceRow[]> {
  if (ticket.type !== 'SERVICE' || fitted.length === 0) return [];
  const fittedClasses = new Set(fitted.map((device) => hardwareClass(device.type)));
  const wasOnVehicle = await tx.db
    .select()
    .from(devices)
    .where(
      and(
        eq(devices.status, 'INSTALLED'),
        notInArray(
          devices.id,
          fitted.map((device) => device.id),
        ),
        eq(devices.vehicleNumber, ticket.vehicleNumber),
      ),
    );
  const replaced = wasOnVehicle.filter((device) => fittedClasses.has(hardwareClass(device.type)));
  if (replaced.length === 0) return [];

  await tx.db
    .update(devices)
    .set({ status: 'FAULTY', holderId: null, ticketId: ticket.id, updatedAt: tx.clock.now() })
    .where(
      inArray(
        devices.id,
        replaced.map((device) => device.id),
      ),
    );
  return replaced;
}

async function approve(tx: Ctx, actor: Actor, ticket: TicketRow): Promise<TicketRow> {
  const closed = await setStatus(tx, ticket.id, 'CLOSED');
  const fitted = (await boundDevices(tx.db, ticket.id)).map((bound) => bound.device);
  assertStillFitted(ticket, fitted);
  // Retire first: it looks for devices still marked as installed on the vehicle.
  const retired = await retireReplaced(tx, ticket, fitted);
  await markInstalled(tx, ticket, fitted);
  await activateSubscriptionOfTicket(tx, ticket.id);

  const faulty = retired.map((device) => device.identifier).join(', ');
  await recordEvent(
    tx,
    ticket.id,
    'APPROVED',
    actor.id,
    `Approved and activated on ${ticket.vehicleNumber}${faulty ? `. Replaced device marked faulty: ${faulty}` : ''}`,
  );
  notifyInventoryChanged(tx, ticket.assigneeId);
  await notify(tx, [ticket.assigneeId], {
    kind: 'JOB_APPROVED',
    title: `${ticket.vehicleNumber} approved`,
    body: 'Your installation passed review and the device is active. Good work.',
    ticketId: ticket.id,
  });
  await notifySeller(tx, ticket);
  return closed;
}

/** The salesperson who sold this vehicle's plan hears that it is now running. */
async function notifySeller(tx: Ctx, ticket: TicketRow): Promise<void> {
  const [sale] = await tx.db
    .select({ saleId: sales.id, soldBy: sales.soldBy })
    .from(subscriptions)
    .innerJoin(sales, eq(sales.id, subscriptions.saleId))
    .where(eq(subscriptions.ticketId, ticket.id))
    .limit(1);
  if (!sale) return;
  await notify(tx, [sale.soldBy], {
    kind: 'INSTALLATION_DONE',
    title: `${ticket.vehicleNumber} is installed`,
    body: `The installation from sale ${sale.saleId} was approved and the customer's plan is now active.`,
    ticketId: ticket.id,
    saleId: sale.saleId,
  });
}

async function reject(
  tx: Ctx,
  actor: Actor,
  ticket: TicketRow,
  review: Review,
): Promise<TicketRow> {
  const reopened = await reopenSteps(tx, ticket.id, review.reopenFrom);
  const rework = await setStatus(tx, ticket.id, 'REWORK');
  await recordEvent(
    tx,
    ticket.id,
    'REJECTED',
    actor.id,
    `Sent back for rework from ${stepName(reopened)}: ${review.note ?? ''}`.trim(),
  );
  await notify(tx, [ticket.assigneeId], {
    kind: 'JOB_REWORK',
    title: `${ticket.vehicleNumber} needs rework`,
    body: `Redo from ${stepName(reopened)}. ${review.note ?? ''}`.trim(),
    ticketId: ticket.id,
  });
  return rework;
}

/** The IoT team's decision on a submitted ticket: activate and close, or send back. */
export async function reviewTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  review: Review,
): Promise<TicketDetail> {
  return inTransaction(ctx, async (tx) => {
    const ticket = await requireTicket(tx.db, ticketId);
    if (ticket.status !== 'IN_REVIEW') throw invalidState(NOT_IN_REVIEW);

    const decided =
      review.decision === 'APPROVE'
        ? await approve(tx, actor, ticket)
        : await reject(tx, actor, ticket, review);
    await tx.db.insert(ticketReviews).values({
      ticketId,
      decision: review.decision,
      note: review.note || null,
      reviewerId: actor.id,
      createdAt: tx.clock.now(),
    });

    notifyTicketUpdated(tx, decided);
    notifyReviewChanged(tx);
    return buildTicketDetail(tx, decided, actor);
  });
}
