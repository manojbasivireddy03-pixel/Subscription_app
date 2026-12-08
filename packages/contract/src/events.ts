import { z } from 'zod';
import { TicketStatus } from './enums';
import { Notification, Offer } from './schemas';

/**
 * Server-sent events pushed on `GET /events`. Each SSE frame is
 * `event: <type>\ndata: <json>\n\n` where the JSON matches one of these shapes.
 *
 * Delivery rules:
 *  - offer.*          only to the technician the offer belongs to
 *  - ticket.updated   to the assignee and to all staff
 *  - review.changed   to ADMIN
 *  - inventory.changed to the technician whose stock changed
 *  - notification.created  only to the person the notification is for
 *
 * Events are hints, not state: clients refetch the affected queries on receipt.
 */
export const RealtimeEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('offer.created'), offer: Offer }),
  z.object({
    type: z.literal('offer.closed'),
    offerId: z.string(),
    ticketId: z.number().int(),
    /** WITHDRAWN: an admin took back a job offered to this technician alone. */
    reason: z.enum(['ACCEPTED_BY_OTHER', 'CANCELLED', 'EXPIRED', 'ASSIGNED_MANUALLY', 'WITHDRAWN']),
  }),
  z.object({
    type: z.literal('ticket.updated'),
    ticketId: z.number().int(),
    status: TicketStatus,
  }),
  z.object({ type: z.literal('review.changed') }),
  z.object({ type: z.literal('inventory.changed') }),
  z.object({ type: z.literal('notification.created'), notification: Notification }),
  z.object({ type: z.literal('ping') }),
]);
export type RealtimeEvent = z.infer<typeof RealtimeEvent>;
export type RealtimeEventType = RealtimeEvent['type'];
