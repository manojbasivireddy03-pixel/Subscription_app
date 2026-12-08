import {
  type BulkAssignResult,
  formatDateRange,
  type Offer,
  type OfferRecipient,
  PLAN_LABEL,
  type TicketDetail,
  ticketTypeLabel,
} from '@fsm/contract';
import { and, asc, desc, eq, exists, gt, inArray, isNull, lte, notExists, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { AppError, fieldError, invalidState, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { sameCity } from '../../core/sql';
import type { Db } from '../../db/client';
import { type JobOfferRow, jobOffers, type TicketRow, tickets, users } from '../../db/schema';
import { notify, notifyAdmins } from '../notifications/service';
import { notifyOfferClosed, notifyOfferCreated, notifyTicketUpdated } from '../realtime/notify';
import { lockTicket, requireTicket } from '../tickets/access';
import { buildTicketDetail } from '../tickets/detail';
import { recordEvent } from '../tickets/timeline';

type OfferClosedReason = Parameters<typeof notifyOfferClosed>[2];

const technicians = (count: number): string =>
  `${count} ${count === 1 ? 'technician' : 'technicians'}`;

function offerExpiry(ctx: Ctx): Date {
  return new Date(ctx.clock.now().getTime() + ctx.config.offerTtlMinutes * 60_000);
}

/** "Installation, AIS 140 for KA01AB1234 in Chennai" */
export function describeJob(
  ticket: Pick<TicketRow, 'type' | 'plan' | 'vehicleNumber' | 'city'>,
): string {
  return `${ticketTypeLabel(ticket.type)}, ${PLAN_LABEL[ticket.plan]} for ${ticket.vehicleNumber} in ${ticket.city}`;
}

/** What a technician may see before accepting: no owner name, phone or street address. */
export function toOffer(
  offer: JobOfferRow,
  ticket: TicketRow,
  offeredByName: string | null = null,
): Offer {
  return {
    id: offer.id,
    ticketId: ticket.id,
    status: offer.status,
    type: ticket.type,
    plan: ticket.plan,
    relayInstallation: ticket.relayInstallation,
    serviceChargeApplicable: ticket.serviceChargeApplicable,
    vehicleNumber: ticket.vehicleNumber,
    city: ticket.city,
    state: ticket.state,
    appointmentFrom: ticket.appointmentFrom,
    appointmentTo: ticket.appointmentTo,
    dueDate: ticket.dueDate,
    direct: offer.direct,
    offeredByName: offer.direct ? offeredByName : null,
    createdAt: offer.createdAt.toISOString(),
    expiresAt: offer.expiresAt.toISOString(),
  };
}

/** Active, online technicians working in the ticket's city (compared case-insensitively). */
async function eligibleTechnicianIds(db: Db, city: string): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, 'TECHNICIAN'),
        eq(users.active, true),
        eq(users.isOnline, true),
        sameCity(users.city, city),
      ),
    );
  return rows.map((row) => row.id);
}

async function createOffers(
  tx: Ctx,
  ticket: TicketRow,
  technicianIds: string[],
): Promise<JobOfferRow[]> {
  if (technicianIds.length === 0) return [];
  const createdAt = tx.clock.now();
  const expiresAt = offerExpiry(tx);
  const offers = await tx.db
    .insert(jobOffers)
    .values(
      technicianIds.map((technicianId) => ({
        ticketId: ticket.id,
        technicianId,
        status: 'PENDING' as const,
        createdAt,
        expiresAt,
      })),
    )
    .onConflictDoNothing()
    .returning();
  for (const offer of offers) notifyOfferCreated(tx, offer.technicianId, toOffer(offer, ticket));
  return offers;
}

/** Put a ticket on offer to the whole city (status OPEN, BROADCAST). Returns the new row. */
async function markBroadcast(tx: Ctx, ticketId: number): Promise<TicketRow> {
  const [ticket] = await tx.db
    .update(tickets)
    .set({ status: 'OPEN', dispatchMode: 'BROADCAST', updatedAt: tx.clock.now() })
    .where(eq(tickets.id, ticketId))
    .returning();
  if (!ticket) throw notFound(`Ticket ${ticketId} does not exist`);
  return ticket;
}

/** Offer a new ticket to every eligible technician and note it on the timeline. */
export async function broadcastTicket(
  tx: Ctx,
  raised: TicketRow,
  actorId: string | null,
): Promise<TicketRow> {
  const ticket = await markBroadcast(tx, raised.id);
  const offers = await createOffers(tx, ticket, await eligibleTechnicianIds(tx.db, ticket.city));
  await recordEvent(
    tx,
    ticket.id,
    'BROADCAST',
    actorId,
    `Offered to ${technicians(offers.length)}`,
  );
  return ticket;
}

/**
 * Every declined or expired offer on the ticket goes back to PENDING with a fresh expiry,
 * whoever holds it: a technician who is offline right now finds it when they come back.
 * They become city-wide offers, whatever they were before.
 */
async function reopenOffers(tx: Ctx, ticket: TicketRow): Promise<number> {
  const now = tx.clock.now();
  const reopened = await tx.db
    .update(jobOffers)
    .set({
      status: 'PENDING',
      direct: false,
      offeredBy: null,
      declineReason: null,
      createdAt: now,
      expiresAt: offerExpiry(tx),
      respondedAt: null,
    })
    .where(
      and(
        eq(jobOffers.ticketId, ticket.id),
        or(
          inArray(jobOffers.status, ['DECLINED', 'EXPIRED']),
          // Past its deadline but not swept yet: expired in all but name.
          and(eq(jobOffers.status, 'PENDING'), lte(jobOffers.expiresAt, now)),
        ),
      ),
    )
    .returning();
  for (const offer of reopened) notifyOfferCreated(tx, offer.technicianId, toOffer(offer, ticket));
  return reopened.length;
}

/**
 * Offer a ticket nobody holds to every online technician in its city: one waiting for an
 * admin, or one on offer already (a job offered to one technician is withdrawn from them).
 * Returns how many technicians were (re)offered the job.
 */
export async function rebroadcastTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
): Promise<{ offersCreated: number }> {
  return inTransaction(ctx, async (tx) => {
    const before = await lockTicket(tx.db, ticketId);
    if (before.status !== 'OPEN' && before.status !== 'PENDING_DISPATCH') {
      throw invalidState('Only a ticket that nobody has accepted can be offered to the city');
    }
    if (before.dispatchMode === 'DIRECT') await closePendingOffers(tx, ticketId, 'WITHDRAWN');
    const ticket = await markBroadcast(tx, ticketId);
    const reopened = await reopenOffers(tx, ticket);
    // Technicians who became eligible since the last broadcast have no offer row yet.
    const eligible = await eligibleTechnicianIds(tx.db, ticket.city);
    const created = await createOffers(tx, ticket, eligible);
    const offersCreated = reopened + created.length;

    await recordEvent(
      tx,
      ticketId,
      'BROADCAST',
      actor.id,
      before.status === 'OPEN'
        ? `Offered again to ${technicians(offersCreated)}`
        : `Offered to ${technicians(offersCreated)} in ${ticket.city}`,
    );
    notifyTicketUpdated(tx, ticket);
    return { offersCreated };
  });
}

/**
 * When a technician comes online, offer them every ticket on offer to their city that they
 * missed. Jobs an admin offered to someone in particular are not shared out this way.
 */
export async function offerOpenTicketsTo(
  tx: Ctx,
  technician: { id: string; city: string | null },
): Promise<number> {
  if (!technician.city) return 0;
  const missed = await tx.db
    .select()
    .from(tickets)
    .where(
      and(
        eq(tickets.status, 'OPEN'),
        eq(tickets.dispatchMode, 'BROADCAST'),
        sameCity(tickets.city, technician.city),
        notExists(
          tx.db
            .select({ id: jobOffers.id })
            .from(jobOffers)
            .where(
              and(eq(jobOffers.ticketId, tickets.id), eq(jobOffers.technicianId, technician.id)),
            ),
        ),
      ),
    )
    .orderBy(asc(tickets.id));
  for (const ticket of missed) {
    const offers = await createOffers(tx, ticket, [technician.id]);
    // Let the console's dispatch view know its "offered to" list changed.
    if (offers.length > 0) notifyTicketUpdated(tx, ticket);
  }
  return missed.length;
}

const offeredBy = alias(users, 'offered_by');

/** Pending, unexpired offers on tickets that are still unclaimed. */
export async function listMyOffers(ctx: Ctx, actor: Actor): Promise<{ items: Offer[] }> {
  const rows = await ctx.db
    .select({ offer: jobOffers, ticket: tickets, offeredByName: offeredBy.name })
    .from(jobOffers)
    .innerJoin(tickets, eq(tickets.id, jobOffers.ticketId))
    .leftJoin(offeredBy, eq(offeredBy.id, jobOffers.offeredBy))
    .where(
      and(
        eq(jobOffers.technicianId, actor.id),
        eq(jobOffers.status, 'PENDING'),
        gt(jobOffers.expiresAt, ctx.clock.now()),
        eq(tickets.status, 'OPEN'),
      ),
    )
    .orderBy(desc(jobOffers.createdAt), desc(tickets.id));
  return { items: rows.map((row) => toOffer(row.offer, row.ticket, row.offeredByName)) };
}

/** Console view: who was offered the ticket and how each responded, latest first. */
export async function listTicketOffers(
  ctx: Ctx,
  ticketId: number,
): Promise<{ items: OfferRecipient[] }> {
  await requireTicket(ctx.db, ticketId);
  const now = ctx.clock.now();
  const rows = await ctx.db
    .select({ offer: jobOffers, technicianName: users.name })
    .from(jobOffers)
    .innerJoin(users, eq(users.id, jobOffers.technicianId))
    .where(eq(jobOffers.ticketId, ticketId))
    .orderBy(desc(jobOffers.createdAt), asc(users.name));
  return {
    items: rows.map(({ offer, technicianName }) => ({
      offerId: offer.id,
      technicianId: offer.technicianId,
      technicianName,
      // Past its expiry but not swept yet is already expired as far as anyone can tell.
      status: offer.status === 'PENDING' && offer.expiresAt <= now ? 'EXPIRED' : offer.status,
      direct: offer.direct,
      declineReason: offer.declineReason,
      createdAt: offer.createdAt.toISOString(),
      expiresAt: offer.expiresAt.toISOString(),
      respondedAt: offer.respondedAt ? offer.respondedAt.toISOString() : null,
    })),
  };
}

async function requireOwnOffer(db: Db, actor: Actor, offerId: string): Promise<JobOfferRow> {
  const [offer] = isUuid(offerId)
    ? await db
        .select()
        .from(jobOffers)
        .where(and(eq(jobOffers.id, offerId), eq(jobOffers.technicianId, actor.id)))
        .limit(1)
    : [];
  if (!offer) throw notFound('This job offer does not exist');
  return offer;
}

/**
 * Close every still-pending offer on a ticket and tell each technician why. A technician
 * the ticket was just handed to (`assigneeId`) is not told: their own offer closes too, but
 * "assigned to another technician" would be wrong, and `ticket.updated` reaches them anyway.
 */
export async function closePendingOffers(
  tx: Ctx,
  ticketId: number,
  reason: OfferClosedReason,
  assigneeId?: string,
): Promise<JobOfferRow[]> {
  const closed = await tx.db
    .update(jobOffers)
    .set({ status: 'EXPIRED' })
    .where(and(eq(jobOffers.ticketId, ticketId), eq(jobOffers.status, 'PENDING')))
    .returning();
  for (const offer of closed) {
    if (offer.technicianId !== assigneeId) notifyOfferClosed(tx, offer, reason);
  }
  return closed;
}

function offerUnavailable(ticket: TicketRow): AppError {
  const message =
    ticket.status === 'CANCELLED'
      ? 'This job was cancelled'
      : ticket.status === 'OPEN' || ticket.status === 'PENDING_DISPATCH'
        ? 'This offer has expired or was withdrawn'
        : 'This job was just taken by another technician';
  return new AppError('OFFER_UNAVAILABLE', message);
}

/**
 * First accept wins. The claim is one conditional UPDATE: it succeeds only while the ticket
 * is still unclaimed and this technician's offer is pending and unexpired. Zero rows back
 * means someone else got there first (or the offer lapsed).
 */
async function claimTicket(tx: Ctx, offer: JobOfferRow): Promise<TicketRow | null> {
  const now = tx.clock.now();
  const liveOffer = tx.db
    .select({ id: jobOffers.id })
    .from(jobOffers)
    .where(
      and(
        eq(jobOffers.id, offer.id),
        eq(jobOffers.status, 'PENDING'),
        gt(jobOffers.expiresAt, now),
      ),
    );
  const [claimed] = await tx.db
    .update(tickets)
    .set({
      assigneeId: offer.technicianId,
      status: 'ASSIGNED',
      dispatchMode: null,
      assignedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(tickets.id, offer.ticketId),
        eq(tickets.status, 'OPEN'),
        isNull(tickets.assigneeId),
        exists(liveOffer),
      ),
    )
    .returning();
  return claimed ?? null;
}

export async function acceptOffer(ctx: Ctx, actor: Actor, offerId: string): Promise<TicketDetail> {
  return inTransaction(ctx, async (tx) => {
    const offer = await requireOwnOffer(tx.db, actor, offerId);
    const ticket = await claimTicket(tx, offer);
    if (!ticket) {
      const current = await requireTicket(tx.db, offer.ticketId);
      // A second tap on Accept by the winner is not an error: the job is already theirs.
      const alreadyMine = offer.status === 'ACCEPTED' && current.assigneeId === actor.id;
      if (alreadyMine) return buildTicketDetail(tx, current, actor);
      throw offerUnavailable(current);
    }

    const accepted = await tx.db
      .update(jobOffers)
      .set({ status: 'ACCEPTED', respondedAt: tx.clock.now() })
      .where(and(eq(jobOffers.id, offer.id), eq(jobOffers.status, 'PENDING')))
      .returning({ id: jobOffers.id });
    // Their own decline landed between the claim and this line: the decline stands, and
    // throwing here gives the ticket back.
    if (accepted.length === 0) {
      throw new AppError('OFFER_UNAVAILABLE', 'This offer is no longer open');
    }
    await closePendingOffers(tx, ticket.id, 'ACCEPTED_BY_OTHER');
    await recordEvent(tx, ticket.id, 'ACCEPTED', actor.id, `Accepted by ${actor.name}`);
    if (offer.direct) {
      await notifyAdmins(tx, {
        kind: 'OFFER_ACCEPTED',
        title: `${actor.name} accepted ${ticket.vehicleNumber}`,
        body: `${describeJob(ticket)}. Appointment ${formatDateRange(ticket.appointmentFrom, ticket.appointmentTo)}.`,
        ticketId: ticket.id,
      });
    }
    notifyTicketUpdated(tx, ticket);
    return buildTicketDetail(tx, ticket, actor);
  });
}

const ALREADY_ACCEPTED = 'You already accepted this job';

/**
 * A job offered to this technician alone goes back to the admins ("needs a technician") with
 * the reason; a job offered to the whole city stays on offer to the others. Rejecting an
 * offer already rejected or expired is a no-op. The answer is "rejected" only when the offer
 * was still pending at the moment of the write: if an accept got in first, the job is theirs
 * and saying otherwise would hide a ticket assigned to them.
 */
export async function declineOffer(
  ctx: Ctx,
  actor: Actor,
  offerId: string,
  reason: string,
): Promise<{ ok: true }> {
  const offer = await requireOwnOffer(ctx.db, actor, offerId);
  if (offer.status === 'ACCEPTED') throw invalidState(ALREADY_ACCEPTED);
  if (offer.status !== 'PENDING') return { ok: true };

  return inTransaction(ctx, async (tx) => {
    // Hold the ticket so an admin re-offering it at the same moment waits for this.
    const ticket = await lockTicket(tx.db, offer.ticketId);
    const now = tx.clock.now();
    const declined = await tx.db
      .update(jobOffers)
      .set({ status: 'DECLINED', declineReason: reason, respondedAt: now })
      .where(and(eq(jobOffers.id, offer.id), eq(jobOffers.status, 'PENDING')))
      .returning();
    const row = declined[0];
    if (!row) {
      const current = await requireOwnOffer(tx.db, actor, offerId);
      throw invalidState(
        current.status === 'ACCEPTED'
          ? ALREADY_ACCEPTED
          : 'This offer changed while you were answering it. Reload your job offers.',
      );
    }
    await recordEvent(tx, ticket.id, 'DECLINED', actor.id, `Rejected by ${actor.name}: ${reason}`);

    let current = ticket;
    if (row.direct && ticket.status === 'OPEN' && ticket.dispatchMode === 'DIRECT') {
      current = await backToAdmins(tx, ticket.id);
      await notifyAdmins(tx, {
        kind: 'OFFER_DECLINED',
        title: `${actor.name} rejected ${ticket.vehicleNumber}`,
        body: `Reason: ${reason}. Choose another technician for this job.`,
        ticketId: ticket.id,
      });
    }
    // Let the console's dispatch view know its "offered to" list changed.
    notifyTicketUpdated(tx, current);
    return { ok: true };
  });
}

/** Nobody is taking the job: it waits for an admin again. */
async function backToAdmins(tx: Ctx, ticketId: number): Promise<TicketRow> {
  const [ticket] = await tx.db
    .update(tickets)
    .set({ status: 'PENDING_DISPATCH', dispatchMode: null, updatedAt: tx.clock.now() })
    .where(eq(tickets.id, ticketId))
    .returning();
  if (!ticket) throw notFound(`Ticket ${ticketId} does not exist`);
  return ticket;
}

export async function requireActiveTechnician(db: Db, technicianId: string) {
  const [technician] = isUuid(technicianId)
    ? await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(
          and(eq(users.id, technicianId), eq(users.role, 'TECHNICIAN'), eq(users.active, true)),
        )
        .limit(1)
    : [];
  if (!technician) throw fieldError('technicianId', 'Choose an active technician');
  return technician;
}

type Technician = Awaited<ReturnType<typeof requireActiveTechnician>>;

/** Statuses from which an admin may (re)choose the technician: nobody has started work. */
const ASSIGNABLE = new Set<TicketRow['status']>(['PENDING_DISPATCH', 'OPEN', 'ASSIGNED']);

/**
 * Offer one ticket to one technician, inside the caller's transaction. Whoever else had it
 * on offer loses it; a technician who accepted it but has not started is told it was given
 * to someone else. The chosen technician still has to accept.
 */
export async function offerToTechnicianInTx(
  tx: Ctx,
  actor: Actor,
  ticketId: number,
  technician: Technician,
): Promise<TicketRow> {
  const before = await lockTicket(tx.db, ticketId);
  if (!ASSIGNABLE.has(before.status)) {
    throw invalidState('Only a ticket nobody has started on can be given to a technician');
  }
  if (before.status === 'ASSIGNED' && before.assigneeId === technician.id) {
    throw invalidState(`${technician.name} already has this job`);
  }
  const previous = before.status === 'ASSIGNED' ? before.assigneeId : null;
  const now = tx.clock.now();

  await closePendingOffers(tx, ticketId, 'ASSIGNED_MANUALLY', technician.id);
  const [ticket] = await tx.db
    .update(tickets)
    .set({
      status: 'OPEN',
      dispatchMode: 'DIRECT',
      assigneeId: null,
      assignedAt: null,
      updatedAt: now,
    })
    .where(eq(tickets.id, ticketId))
    .returning();
  if (!ticket) throw notFound(`Ticket ${ticketId} does not exist`);

  const fresh = {
    status: 'PENDING' as const,
    direct: true,
    offeredBy: actor.id,
    declineReason: null,
    createdAt: now,
    expiresAt: offerExpiry(tx),
    respondedAt: null,
  };
  const [offer] = await tx.db
    .insert(jobOffers)
    .values({ ticketId, technicianId: technician.id, ...fresh })
    .onConflictDoUpdate({ target: [jobOffers.ticketId, jobOffers.technicianId], set: fresh })
    .returning();
  if (!offer) throw new Error('Offer upsert returned no row');

  if (previous) {
    const [held] = await tx.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, previous))
      .limit(1);
    await recordEvent(
      tx,
      ticketId,
      'WITHDRAWN',
      actor.id,
      `Taken back from ${held?.name ?? 'the technician'} by ${actor.name}`,
    );
    await notify(tx, [previous], {
      kind: 'JOB_WITHDRAWN',
      title: `${ticket.vehicleNumber} was given to another technician`,
      body: `${actor.name} reassigned this job. It is no longer in your open tickets.`,
      ticketId,
    });
  }
  await recordEvent(
    tx,
    ticketId,
    'OFFERED',
    actor.id,
    `Offered to ${technician.name} by ${actor.name}`,
  );
  notifyOfferCreated(tx, technician.id, toOffer(offer, ticket, actor.name));
  await notify(tx, [technician.id], {
    kind: 'JOB_OFFERED',
    title: `New job: ${ticket.vehicleNumber}`,
    body: `${describeJob(ticket)}, ${formatDateRange(ticket.appointmentFrom, ticket.appointmentTo)}. Accept or reject it within ${tx.config.offerTtlMinutes} minutes.`,
    ticketId,
  });
  notifyTicketUpdated(tx, ticket, previous);
  return ticket;
}

/** Offer a ticket to a named technician, who then accepts or rejects it. */
export async function assignTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  technicianId: string,
): Promise<TicketDetail> {
  return inTransaction(ctx, async (tx) => {
    const technician = await requireActiveTechnician(tx.db, technicianId);
    const ticket = await offerToTechnicianInTx(tx, actor, ticketId, technician);
    return buildTicketDetail(tx, ticket, actor);
  });
}

/**
 * Offer several tickets to one technician, each on its own: one that cannot be offered (taken
 * meanwhile, cancelled, already theirs) is reported and the rest still go out.
 */
export async function bulkAssignTickets(
  ctx: Ctx,
  actor: Actor,
  ticketIds: number[],
  technicianId: string,
): Promise<BulkAssignResult> {
  const technician = await requireActiveTechnician(ctx.db, technicianId);
  const result: BulkAssignResult = { offered: [], skipped: [] };
  for (const ticketId of [...new Set(ticketIds)]) {
    try {
      await inTransaction(ctx, (tx) => offerToTechnicianInTx(tx, actor, ticketId, technician));
      result.offered.push(ticketId);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      result.skipped.push({ ticketId, reason: error.message });
    }
  }
  return result;
}

/**
 * Expire offers past their deadline. Runs every minute; returns how many it closed. A job an
 * admin offered to one technician who did not answer goes back to the admins.
 */
export async function sweepExpiredOffers(ctx: Ctx): Promise<number> {
  return inTransaction(ctx, async (tx) => {
    const expired = await tx.db
      .update(jobOffers)
      .set({ status: 'EXPIRED' })
      .where(and(eq(jobOffers.status, 'PENDING'), lte(jobOffers.expiresAt, tx.clock.now())))
      .returning();
    if (expired.length === 0) return 0;

    for (const offer of expired) notifyOfferClosed(tx, offer, 'EXPIRED');
    const affected = await tx.db
      .select()
      .from(tickets)
      .where(inArray(tickets.id, [...new Set(expired.map((offer) => offer.ticketId))]));
    for (const ticket of affected) {
      const lapsed = expired.find((offer) => offer.ticketId === ticket.id && offer.direct);
      if (lapsed && ticket.status === 'OPEN' && ticket.dispatchMode === 'DIRECT') {
        const [technician] = await tx.db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, lapsed.technicianId))
          .limit(1);
        const name = technician?.name ?? 'The technician';
        const back = await backToAdmins(tx, ticket.id);
        await recordEvent(
          tx,
          ticket.id,
          'OFFER_EXPIRED',
          null,
          `${name} did not answer within ${tx.config.offerTtlMinutes} minutes`,
        );
        await notifyAdmins(tx, {
          kind: 'OFFER_EXPIRED',
          title: `No answer from ${name} on ${ticket.vehicleNumber}`,
          body: `The offer lapsed after ${tx.config.offerTtlMinutes} minutes. Choose a technician again.`,
          ticketId: ticket.id,
        });
        notifyTicketUpdated(tx, back);
      } else {
        // Let the console's dispatch view know its "offered to" list changed.
        notifyTicketUpdated(tx, ticket);
      }
    }
    return expired.length;
  });
}
