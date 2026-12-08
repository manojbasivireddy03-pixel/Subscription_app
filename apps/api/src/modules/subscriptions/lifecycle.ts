import { and, eq } from 'drizzle-orm';
import type { Ctx } from '../../core/context';
import { businessDate } from '../../core/time';
import { subscriptionPlans, subscriptions } from '../../db/schema';
import { termEnd } from './dates';

/**
 * The installation ticket of a sold vehicle was approved: its subscription starts today
 * (business calendar) and runs for the plan's validity, or for good on a lifetime plan. Tickets raised by hand have no
 * subscription, and then nothing happens.
 */
export async function activateSubscriptionOfTicket(tx: Ctx, ticketId: number): Promise<void> {
  const [row] = await tx.db
    .select({ id: subscriptions.id, validityDays: subscriptionPlans.validityDays })
    .from(subscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .where(and(eq(subscriptions.ticketId, ticketId), eq(subscriptions.status, 'PENDING_INSTALL')));
  if (!row) return;

  const now = tx.clock.now();
  const startsOn = businessDate(now);
  await tx.db
    .update(subscriptions)
    .set({
      status: 'ACTIVE',
      startsOn,
      endsOn: termEnd(startsOn, row.validityDays),
      updatedAt: now,
    })
    .where(eq(subscriptions.id, row.id));
}

/** The installation was withdrawn before approval, so the vehicle's subscription never starts. */
export async function cancelSubscriptionOfTicket(tx: Ctx, ticketId: number): Promise<void> {
  await tx.db
    .update(subscriptions)
    .set({ status: 'CANCELLED', updatedAt: tx.clock.now() })
    .where(and(eq(subscriptions.ticketId, ticketId), eq(subscriptions.status, 'PENDING_INSTALL')));
}
