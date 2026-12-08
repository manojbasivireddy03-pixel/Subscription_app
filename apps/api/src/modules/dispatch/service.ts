import type { Offer, OfferRecipient, TicketDetail } from '@fsm/contract';
import { and, asc, desc, eq, exists, gt, inArray, isNull, lte, notExists, or } from 'drizzle-orm';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { AppError, fieldError, invalidState, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { sameCity } from '../../core/sql';
import type { Db } from '../../db/client';
import { type JobOfferRow, jobOffers, type TicketRow, tickets, users } from '../../db/schema';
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

/** What a technician may see before accepting: no owner name, phone or street address. */
export function toOffer(offer: JobOfferRow, ticket: TicketRow): Offer {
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

/** Offer a new ticket to every eligible technician and note it on the timeline. */
export async function broadcastTicket(
  tx: Ctx,
  ticket: TicketRow,
  actorId: string | null,
): Promise<number> {
  const offers = await createOffers(tx, ticket, await eligibleTechnicianIds(tx.db, ticket.city));
  await recordEvent(
    tx,
    ticket.id,
    'BROADCAST',
    actorId,
    `Offered to ${technicians(offers.length)}`,
  );
  return offers.length;
}

/**
 * Every declined or expired offer on the ticket goes back to PENDING with a fresh expiry,
 * whoever holds it: a technician who is offline right now finds it when they come back.
 */
async function reopenOffers(tx: Ctx, ticket: TicketRow): Promise<number> {
  const now = tx.clock.now();
  const reopened = await tx.db
    .update(jobOffers)
    .set({ status: 'PENDING', expiresAt: offerExpiry(tx), respondedAt: null })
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

/** Offer an unclaimed ticket again. Returns how many technicians were (re)offered the job. */
export async function rebroadcastTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
): Promise<{ offersCreated: number }> {
  return inTransaction(ctx, async (tx) => {
    const ticket = await lockTicket(tx.db, ticketId);
    if (ticket.status !== 'OPEN') {
      throw invalidState('Only an unclaimed ticket can be offered again');
    }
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
      `Offered again to ${technicians(offersCreated)}`,
    );
    notifyTicketUpdated(tx, ticket);
    return { offersCreated };
  });
}

/** When a technician comes online, offer them every unclaimed ticket in their city they missed. */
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

/** Pending, unexpired offers on tickets that are still unclaimed. */
export async function listMyOffers(ctx: Ctx, actor: Actor): Promise<{ items: Offer[] }> {
  const rows = await ctx.db
    .select({ offer: jobOffers, ticket: tickets })
    .from(jobOffers)
    .innerJoin(tickets, eq(tickets.id, jobOffers.ticketId))
    .where(
      and(
        eq(jobOffers.technicianId, actor.id),
        eq(jobOffers.status, 'PENDING'),
        gt(jobOffers.expiresAt, ctx.clock.now()),
        eq(tickets.status, 'OPEN'),
      ),
    )
    .orderBy(desc(jobOffers.createdAt), desc(tickets.id));
  return { items: rows.map((row) => toOffer(row.offer, row.ticket)) };
}

/** Console view: who was offered the ticket and how each responded. */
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
    .orderBy(asc(users.name));
  return {
    items: rows.map(({ offer, technicianName }) => ({
      offerId: offer.id,
      technicianId: offer.technicianId,
      technicianName,
      // Past its expiry but not swept yet is already expired as far as anyone can tell.
      status: offer.status === 'PENDING' && offer.expiresAt <= now ? 'EXPIRED' : offer.status,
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
): Promise<void> {
  const closed = await tx.db
    .update(jobOffers)
    .set({ status: 'EXPIRED' })
    .where(and(eq(jobOffers.ticketId, ticketId), eq(jobOffers.status, 'PENDING')))
    .returning();
  for (const offer of closed) {
    if (offer.technicianId !== assigneeId) notifyOfferClosed(tx, offer, reason);
  }
}

function offerUnavailable(ticket: TicketRow): AppError {
  const message =
    ticket.status === 'CANCELLED'
      ? 'This job was cancelled'
      : ticket.status === 'OPEN'
        ? 'This offer has expired'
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
    .set({ assigneeId: offer.technicianId, status: 'ASSIGNED', assignedAt: now, updatedAt: now })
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
    notifyTicketUpdated(tx, ticket);
    return buildTicketDetail(tx, ticket, actor);
  });
}

const ALREADY_ACCEPTED = 'You already accepted this job';

/**
 * Declining only changes the technician's own offer; the ticket stays on offer to others.
 * Declining an offer already declined or expired is a no-op. The answer is "declined" only
 * when the offer was still pending at the moment of the write: if an accept got in first,
 * the job is theirs and saying otherwise would hide a ticket assigned to them.
 */
export async function declineOffer(ctx: Ctx, actor: Actor, offerId: string): Promise<{ ok: true }> {
  const offer = await requireOwnOffer(ctx.db, actor, offerId);
  if (offer.status === 'ACCEPTED') throw invalidState(ALREADY_ACCEPTED);
  if (offer.status !== 'PENDING') return { ok: true };

  const declined = await ctx.db
    .update(jobOffers)
    .set({ status: 'DECLINED', respondedAt: ctx.clock.now() })
    .where(and(eq(jobOffers.id, offer.id), eq(jobOffers.status, 'PENDING')))
    .returning({ id: jobOffers.id });
  if (declined.length === 0) {
    const current = await requireOwnOffer(ctx.db, actor, offerId);
    throw invalidState(
      current.status === 'ACCEPTED'
        ? ALREADY_ACCEPTED
        : 'This offer changed while you were answering it. Reload your job offers.',
    );
  }
  // Let the console's dispatch view know its "offered to" list changed.
  notifyTicketUpdated(ctx, await requireTicket(ctx.db, offer.ticketId));
  return { ok: true };
}

async function requireActiveTechnician(db: Db, technicianId: string) {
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

/** Hand an unclaimed ticket to a named technician. Uses the same conditional claim as accept. */
export async function assignTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  technicianId: string,
): Promise<TicketDetail> {
  return inTransaction(ctx, async (tx) => {
    await requireTicket(tx.db, ticketId);
    const technician = await requireActiveTechnician(tx.db, technicianId);
    const now = tx.clock.now();
    const [ticket] = await tx.db
      .update(tickets)
      .set({ assigneeId: technician.id, status: 'ASSIGNED', assignedAt: now, updatedAt: now })
      .where(and(eq(tickets.id, ticketId), eq(tickets.status, 'OPEN'), isNull(tickets.assigneeId)))
      .returning();
    if (!ticket) throw invalidState('Only an unclaimed ticket can be assigned');

    await closePendingOffers(tx, ticketId, 'ASSIGNED_MANUALLY', technician.id);
    await recordEvent(
      tx,
      ticketId,
      'ASSIGNED_MANUALLY',
      actor.id,
      `Assigned to ${technician.name} by ${actor.name}`,
    );
    notifyTicketUpdated(tx, ticket);
    return buildTicketDetail(tx, ticket, actor);
  });
}

/** Expire offers past their deadline. Runs every minute; returns how many it closed. */
export async function sweepExpiredOffers(ctx: Ctx): Promise<number> {
  return inTransaction(ctx, async (tx) => {
    const expired = await tx.db
      .update(jobOffers)
      .set({ status: 'EXPIRED' })
      .where(and(eq(jobOffers.status, 'PENDING'), lte(jobOffers.expiresAt, tx.clock.now())))
      .returning();
    if (expired.length === 0) return 0;

    for (const offer of expired) notifyOfferClosed(tx, offer, 'EXPIRED');
    // Let the console's dispatch view know its "offered to" list changed.
    const affected = await tx.db
      .select({ id: tickets.id, status: tickets.status, assigneeId: tickets.assigneeId })
      .from(tickets)
      .where(inArray(tickets.id, [...new Set(expired.map((offer) => offer.ticketId))]));
    for (const ticket of affected) notifyTicketUpdated(tx, ticket);
    return expired.length;
  });
}
