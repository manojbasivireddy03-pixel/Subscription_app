import {
  type CancelBody,
  type CreateTicketBody,
  type MyTicketsQuery,
  normaliseVehicleNumber,
  TECHNICIAN_CLOSED_STATUSES,
  TECHNICIAN_OPEN_STATUSES,
  type TicketDetail,
  type TicketList,
  type TicketListQuery,
  ticketTypeLabel,
} from '@fsm/contract';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  like,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { fieldError, invalidState } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { likePattern, pageOffset, sameCity } from '../../core/sql';
import type { Db } from '../../db/client';
import { subscriptions, type TicketRow, tickets, users } from '../../db/schema';
import {
  broadcastTicket,
  closePendingOffers,
  offerToTechnicianInTx,
  requireActiveTechnician,
} from '../dispatch/service';
import { notify } from '../notifications/service';
import { cancelSubscriptionOfTicket } from '../subscriptions/lifecycle';
import { notifyReviewChanged, notifyTicketUpdated } from '../realtime/notify';
import { restoreIfImmobilised } from '../workflow/commands';
import { findDeviceByIdentifier, isInstalledOnVehicle } from '../workflow/devices';
import { materialiseSteps } from '../workflow/engine';
import { assertCanView, requireTicket } from './access';
import { buildTicketDetail } from './detail';
import { toTicketSummary } from './mapper';
import { recordEvent } from './timeline';

type NewTicket = z.output<typeof CreateTicketBody>;
type ListQuery = z.output<typeof TicketListQuery>;
type MyQuery = z.output<typeof MyTicketsQuery>;

function newTicketRow(body: NewTicket, croId: string, now: Date): typeof tickets.$inferInsert {
  return {
    type: body.type,
    plan: body.plan,
    // Waits for an admin until the dispatch below puts it on offer.
    status: 'PENDING_DISPATCH',
    vehicleNumber: body.vehicleNumber,
    foName: body.foName,
    foPhone: body.foPhone,
    croId,
    appointmentFrom: body.appointmentFrom,
    appointmentTo: body.appointmentTo,
    dueDate: body.dueDate ?? body.appointmentTo,
    city: body.city,
    state: body.state,
    streetAddress: body.streetAddress,
    relayInstallation: body.relayInstallation,
    serviceChargeApplicable: body.serviceChargeApplicable,
    issueDescription: body.issueDescription || null,
    // Only a service visit has a device already on the vehicle.
    existingDeviceIdentifier:
      body.type === 'SERVICE' ? (body.existingDeviceIdentifier ?? null) : null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * The device a service ticket names decides whose telemetry the technician reads and which
 * hardware they may work on without holding it, so a mistyped IMEI is refused here: the
 * device must be in inventory as installed on this very vehicle.
 */
async function assertExistingDeviceIsOnVehicle(db: Db, body: NewTicket): Promise<void> {
  if (body.type !== 'SERVICE' || !body.existingDeviceIdentifier) return;
  const device = await findDeviceByIdentifier(db, body.existingDeviceIdentifier);
  if (!device) {
    throw fieldError(
      'existingDeviceIdentifier',
      'No device with this identifier is in inventory. Check the number.',
    );
  }
  if (!isInstalledOnVehicle(device, body)) {
    throw fieldError(
      'existingDeviceIdentifier',
      `Inventory does not show this device as installed on ${body.vehicleNumber}. Check the number, or leave it empty.`,
    );
  }
}

/**
 * Insert a ticket, create its steps and hand it out as `body.dispatch` says (to one
 * technician, to the city, or to nobody yet), inside a transaction the caller owns. A sale
 * uses this to raise one ticket per vehicle at once, all waiting for an admin.
 */
export async function raiseTicketInTx(
  tx: Ctx,
  actor: Actor,
  body: NewTicket,
  createdMessage?: string,
): Promise<TicketRow> {
  await assertExistingDeviceIsOnVehicle(tx.db, body);
  const dispatch = body.dispatch;
  // Checked before anything is written, so a wrong choice leaves no half-raised ticket.
  const technician =
    dispatch.mode === 'TECHNICIAN'
      ? await requireActiveTechnician(tx.db, dispatch.technicianId)
      : null;
  const [ticket] = await tx.db
    .insert(tickets)
    .values(newTicketRow(body, actor.id, tx.clock.now()))
    .returning();
  if (!ticket) throw new Error('Ticket insert returned no row');

  await materialiseSteps(tx, ticket);
  await recordEvent(
    tx,
    ticket.id,
    'CREATED',
    actor.id,
    createdMessage ?? `${ticketTypeLabel(ticket.type)} ticket raised for ${ticket.vehicleNumber}`,
  );
  const handedOut = technician
    ? await offerToTechnicianInTx(tx, actor, ticket.id, technician)
    : dispatch.mode === 'BROADCAST'
      ? await broadcastTicket(tx, ticket, actor.id)
      : ticket;
  notifyTicketUpdated(tx, handedOut);
  return handedOut;
}

/** Raise a ticket, create its steps and hand it out as the admin chose. */
export async function createTicket(ctx: Ctx, actor: Actor, body: NewTicket): Promise<TicketDetail> {
  return inTransaction(ctx, async (tx) => {
    const ticket = await raiseTicketInTx(tx, actor, body);
    return buildTicketDetail(tx, ticket, actor);
  });
}

/** Staff always; a technician only when they are the assignee. */
export async function getTicket(ctx: Ctx, actor: Actor, ticketId: number): Promise<TicketDetail> {
  const ticket = await requireTicket(ctx.db, ticketId);
  assertCanView(actor, ticket);
  return buildTicketDetail(ctx, ticket, actor);
}

/** Console search: vehicle number, owner name, owner phone, or the start of a ticket number. */
function searchFilter(q: string): SQL | undefined {
  const matches: Array<SQL | undefined> = [
    ilike(tickets.foName, likePattern(q)),
    like(tickets.foPhone, likePattern(q)),
  ];
  const plate = normaliseVehicleNumber(q);
  if (plate) matches.push(like(tickets.vehicleNumber, likePattern(plate)));
  if (/^\d{1,9}$/.test(q)) matches.push(sql`${tickets.id}::text like ${`${q}%`}`);
  return or(...matches);
}

function listFilter(db: Db, query: ListQuery): SQL | undefined {
  if (query.assigneeId && !isUuid(query.assigneeId)) {
    throw fieldError('assigneeId', 'Not a valid technician id');
  }
  return and(
    query.q ? searchFilter(query.q) : undefined,
    query.status ? eq(tickets.status, query.status) : undefined,
    query.type ? eq(tickets.type, query.type) : undefined,
    query.plan ? eq(tickets.plan, query.plan) : undefined,
    query.city ? sameCity(tickets.city, query.city) : undefined,
    query.assigneeId ? eq(tickets.assigneeId, query.assigneeId) : undefined,
    query.saleId !== undefined
      ? inArray(
          tickets.id,
          db
            .select({ id: sql<number>`${subscriptions.ticketId}` })
            .from(subscriptions)
            .where(eq(subscriptions.saleId, query.saleId)),
        )
      : undefined,
  );
}

/**
 * All tickets for the console. Sorted by when they were raised, except the review queue
 * (`status=IN_REVIEW`), which is sorted by when the technician submitted.
 */
export async function listTickets(ctx: Ctx, actor: Actor, query: ListQuery): Promise<TicketList> {
  const where = listFilter(ctx.db, query);
  const sortColumn = query.status === 'IN_REVIEW' ? tickets.submittedAt : tickets.createdAt;
  const direction = query.sort === 'asc' ? asc : desc;

  const [totals] = await ctx.db.select({ total: count() }).from(tickets).where(where);
  const rows = await ctx.db
    .select({ ticket: tickets, assigneeName: users.name })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.assigneeId))
    .where(where)
    .orderBy(direction(sortColumn), direction(tickets.id))
    .limit(query.pageSize)
    .offset(pageOffset(query));

  return {
    items: rows.map((row) => toTicketSummary(row.ticket, row.assigneeName, actor)),
    total: totals?.total ?? 0,
  };
}

/** The technician's Open or Closed tab, sorted by due date. Not paginated. */
export async function listMyTickets(ctx: Ctx, actor: Actor, query: MyQuery): Promise<TicketList> {
  const statuses = query.bucket === 'open' ? TECHNICIAN_OPEN_STATUSES : TECHNICIAN_CLOSED_STATUSES;
  const plate = query.q ? normaliseVehicleNumber(query.q) : '';
  const direction = query.sort === 'asc' ? asc : desc;

  const rows = await ctx.db
    .select()
    .from(tickets)
    .where(
      and(
        eq(tickets.assigneeId, actor.id),
        inArray(tickets.status, [...statuses]),
        plate ? like(tickets.vehicleNumber, likePattern(plate)) : undefined,
        query.type ? eq(tickets.type, query.type) : undefined,
        query.plan ? eq(tickets.plan, query.plan) : undefined,
      ),
    )
    .orderBy(direction(tickets.dueDate), direction(tickets.id));

  const items = rows.map((ticket) => toTicketSummary(ticket, actor.name, actor));
  return { items, total: items.length };
}

async function markCancelled(
  tx: Ctx,
  actor: Actor,
  ticketId: number,
  reason: string,
): Promise<TicketRow> {
  const before = await requireTicket(tx.db, ticketId);
  const now = tx.clock.now();
  const [ticket] = await tx.db
    .update(tickets)
    .set({
      status: 'CANCELLED',
      dispatchMode: null,
      cancelReason: reason,
      closedAt: now,
      updatedAt: now,
    })
    .where(and(eq(tickets.id, ticketId), notInArray(tickets.status, ['CLOSED', 'CANCELLED'])))
    .returning();
  if (!ticket) {
    throw invalidState(
      before.status === 'CLOSED'
        ? 'A closed ticket cannot be cancelled'
        : 'This ticket is already cancelled',
    );
  }

  await closePendingOffers(tx, ticketId, 'CANCELLED');
  await cancelSubscriptionOfTicket(tx, ticketId);
  await recordEvent(tx, ticketId, 'CANCELLED', actor.id, `Cancelled: ${reason}`);
  await notify(tx, [ticket.assigneeId], {
    kind: 'JOB_CANCELLED',
    title: `${ticket.vehicleNumber} was cancelled`,
    body: `Reason: ${reason}. You do not need to visit this vehicle.`,
    ticketId,
  });
  notifyTicketUpdated(tx, ticket);
  if (before.status === 'IN_REVIEW') notifyReviewChanged(tx);
  return ticket;
}

/**
 * A job cancelled in the middle of its relay check would leave the vehicle immobilised with
 * nobody working on it, so the cancel sends the restore itself and says on the timeline how
 * that went. The gateway is called after the cancel has committed, never inside it.
 */
async function restoreVehicle(ctx: Ctx, actor: Actor, ticket: TicketRow): Promise<void> {
  const restore = await restoreIfImmobilised(ctx, ticket);
  if (restore.outcome === 'NOT_IMMOBILISED') return;
  const message =
    restore.outcome === 'RESTORED'
      ? `Vehicle restored: it was immobilised through ${restore.identifier}, so a restore command was sent`
      : `Vehicle is still immobilised: the restore command did not reach ${restore.identifier}. The assigned technician can still send it once the device is back online`;
  await recordEvent(ctx, ticket.id, 'CANCELLED', actor.id, message);
  notifyTicketUpdated(ctx, ticket);
}

/** Withdraw a ticket in any state before CLOSED. Pending offers close with it. */
export async function cancelTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  body: z.output<typeof CancelBody>,
): Promise<TicketDetail> {
  const ticket = await inTransaction(ctx, (tx) => markCancelled(tx, actor, ticketId, body.reason));
  await restoreVehicle(ctx, actor, ticket);
  return buildTicketDetail(ctx, ticket, actor);
}
