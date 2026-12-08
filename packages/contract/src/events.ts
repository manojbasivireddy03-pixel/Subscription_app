import { z } from 'zod';
import { TicketStatus } from './enums';
import { Offer } from './schemas';

/**
 * Server-sent events pushed on `GET /events`. Each SSE frame is
 * `event: <type>\ndata: <json>\n\n` where the JSON matches one of these shapes.
 *
 * Delivery rules:
 *  - offer.*          only to the technician the offer belongs to
 *  - ticket.updated   to the assignee and to all staff
 *  - review.changed   to ADMIN
 *  - inventory.changed to the technician whose stock changed
 *
 * Events are hints, not state: clients refetch the affected queries on receipt.
 */
export const RealtimeEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('offer.created'), offer: Offer }),
  z.object({
    type: z.literal('offer.closed'),
    offerId: z.string(),
    ticketId: z.number().int(),
    reason: z.enum(['ACCEPTED_BY_OTHER', 'CANCELLED', 'EXPIRED', 'ASSIGNED_MANUALLY']),
  }),
  z.object({
    type: z.literal('ticket.updated'),
    ticketId: z.number().int(),
    status: TicketStatus,
  }),
  z.object({ type: z.literal('review.changed') }),
  z.object({ type: z.literal('inventory.changed') }),
  z.object({ type: z.literal('ping') }),
]);
export type RealtimeEvent = z.infer<typeof RealtimeEvent>;
export type RealtimeEventType = RealtimeEvent['type'];
