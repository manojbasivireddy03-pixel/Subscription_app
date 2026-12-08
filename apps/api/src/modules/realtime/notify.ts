import { type Notification, type Offer, STAFF_ROLES } from '@fsm/contract';
import type { Ctx } from '../../core/context';
import type { TicketRow } from '../../db/schema';

/**
 * The delivery rules from the contract's events.ts, in one place:
 *   offer.*            only the technician the offer belongs to
 *   ticket.updated     the assignee and all staff
 *   review.changed     admins
 *   inventory.changed  the technician whose stock changed
 *   notification.created  the one person it is for
 */

type OfferClosedReason =
  'ACCEPTED_BY_OTHER' | 'CANCELLED' | 'EXPIRED' | 'ASSIGNED_MANUALLY' | 'WITHDRAWN';

export function notifyNotificationCreated(
  ctx: Ctx,
  recipientId: string,
  notification: Notification,
): void {
  ctx.bus.publish({ userIds: [recipientId] }, { type: 'notification.created', notification });
}

export function notifyOfferCreated(ctx: Ctx, technicianId: string, offer: Offer): void {
  ctx.bus.publish({ userIds: [technicianId] }, { type: 'offer.created', offer });
}

export function notifyOfferClosed(
  ctx: Ctx,
  offer: { id: string; ticketId: number; technicianId: string },
  reason: OfferClosedReason,
): void {
  ctx.bus.publish(
    { userIds: [offer.technicianId] },
    { type: 'offer.closed', offerId: offer.id, ticketId: offer.ticketId, reason },
  );
}

/** `alsoTell`: a technician who no longer holds the ticket but had it a moment ago. */
export function notifyTicketUpdated(
  ctx: Ctx,
  ticket: Pick<TicketRow, 'id' | 'status' | 'assigneeId'>,
  alsoTell?: string | null,
): void {
  const userIds = [ticket.assigneeId, alsoTell].filter((id): id is string => Boolean(id));
  ctx.bus.publish(
    { roles: STAFF_ROLES, userIds },
    { type: 'ticket.updated', ticketId: ticket.id, status: ticket.status },
  );
}

export function notifyReviewChanged(ctx: Ctx): void {
  ctx.bus.publish({ roles: ['ADMIN'] }, { type: 'review.changed' });
}

export function notifyInventoryChanged(ctx: Ctx, technicianId: string | null | undefined): void {
  if (!technicianId) return;
  ctx.bus.publish({ userIds: [technicianId] }, { type: 'inventory.changed' });
}
