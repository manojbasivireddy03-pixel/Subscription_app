import type { DashboardSummary, TicketStatus } from '@fsm/contract';
import { and, count, eq, gte } from 'drizzle-orm';
import type { Ctx } from '../../core/context';
import { startOfBusinessWeek } from '../../core/time';
import { devices, tickets, users } from '../../db/schema';

/** Console home page counters. */
export async function getDashboardSummary(ctx: Ctx): Promise<DashboardSummary> {
  const byStatus = await ctx.db
    .select({ status: tickets.status, total: count() })
    .from(tickets)
    .groupBy(tickets.status);
  const ticketsIn = (status: TicketStatus): number =>
    byStatus.find((row) => row.status === status)?.total ?? 0;

  const [closed] = await ctx.db
    .select({ total: count() })
    .from(tickets)
    .where(
      and(
        eq(tickets.status, 'CLOSED'),
        gte(tickets.closedAt, startOfBusinessWeek(ctx.clock.now())),
      ),
    );
  const roster = await ctx.db
    .select({ isOnline: users.isOnline, total: count() })
    .from(users)
    .where(and(eq(users.role, 'TECHNICIAN'), eq(users.active, true)))
    .groupBy(users.isOnline);
  const [stock] = await ctx.db
    .select({ total: count() })
    .from(devices)
    .where(eq(devices.status, 'IN_STOCK'));

  return {
    awaitingDispatch: ticketsIn('PENDING_DISPATCH'),
    unclaimed: ticketsIn('OPEN'),
    assigned: ticketsIn('ASSIGNED'),
    inProgress: ticketsIn('IN_PROGRESS'),
    inReview: ticketsIn('IN_REVIEW'),
    rework: ticketsIn('REWORK'),
    closedThisWeek: closed?.total ?? 0,
    techniciansOnline: roster.find((row) => row.isOnline)?.total ?? 0,
    techniciansTotal: roster.reduce((sum, row) => sum + row.total, 0),
    devicesInStock: stock?.total ?? 0,
  };
}
