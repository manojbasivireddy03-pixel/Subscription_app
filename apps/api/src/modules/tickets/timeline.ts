import type { TicketEventType } from '@fsm/contract';
import type { Ctx } from '../../core/context';
import { ticketEvents } from '../../db/schema';

/** Append one line to a ticket's timeline. Every state change goes through here. */
export async function recordEvent(
  ctx: Ctx,
  ticketId: number,
  type: TicketEventType,
  actorId: string | null,
  message: string,
): Promise<void> {
  await ctx.db
    .insert(ticketEvents)
    .values({ ticketId, type, actorId, message, createdAt: ctx.clock.now() });
}
