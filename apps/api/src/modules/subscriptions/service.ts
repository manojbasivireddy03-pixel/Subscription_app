import {
  type CancelSubscriptionBody,
  EXPIRING_SOON_DAYS,
  EXPIRING_THIS_WEEK_DAYS,
  type ExtendSubscriptionBody,
  type PlanKind,
  normaliseVehicleNumber,
  type Subscription,
  type SubscriptionCounts,
  type SubscriptionList,
  type SubscriptionListQuery,
  type SubscriptionStatus,
} from '@fsm/contract';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  like,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';
import { type Ctx, inTransaction } from '../../core/context';
import { fieldError, invalidState, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { likePattern, pageOffset } from '../../core/sql';
import { businessDate } from '../../core/time';
import type { Db } from '../../db/client';
import {
  customers,
  type SubscriptionRow,
  subscriptionPlans,
  subscriptions,
  tickets,
} from '../../db/schema';
import { addDays, daysBetween } from './dates';

type ListQuery = z.output<typeof SubscriptionListQuery>;

/** EXPIRED is never stored: an ACTIVE subscription whose last day is behind us. */
export function effectiveStatus(
  row: Pick<SubscriptionRow, 'status' | 'endsOn'>,
  today: string,
): SubscriptionStatus {
  if (row.status === 'ACTIVE' && row.endsOn && row.endsOn < today) return 'EXPIRED';
  return row.status;
}

/** SQL for one effective status, matching `effectiveStatus`. */
function statusFilter(status: SubscriptionStatus, today: string): SQL | undefined {
  switch (status) {
    case 'ACTIVE':
      return and(
        eq(subscriptions.status, 'ACTIVE'),
        or(isNull(subscriptions.endsOn), gte(subscriptions.endsOn, today)),
      );
    case 'EXPIRED':
      return and(eq(subscriptions.status, 'ACTIVE'), lt(subscriptions.endsOn, today));
    default:
      return eq(subscriptions.status, status);
  }
}

function expiringFilter(today: string, withinDays: number): SQL | undefined {
  return and(
    eq(subscriptions.status, 'ACTIVE'),
    gte(subscriptions.endsOn, today),
    lte(subscriptions.endsOn, addDays(today, withinDays)),
  );
}

function searchFilter(q: string): SQL | undefined {
  const matches: Array<SQL | undefined> = [
    ilike(customers.name, likePattern(q)),
    ilike(customers.companyName, likePattern(q)),
    like(customers.phone, likePattern(q)),
    ilike(subscriptionPlans.name, likePattern(q)),
  ];
  const plate = normaliseVehicleNumber(q);
  if (plate) matches.push(like(subscriptions.vehicleNumber, likePattern(plate)));
  return or(...matches);
}

const columns = {
  subscription: subscriptions,
  customerName: customers.name,
  customerPhone: customers.phone,
  planName: subscriptionPlans.name,
  planKind: subscriptionPlans.kind,
  hardware: subscriptionPlans.hardware,
  ticketStatus: tickets.status,
};

type JoinedRow = {
  subscription: SubscriptionRow;
  customerName: string;
  customerPhone: string;
  planName: string;
  planKind: Subscription['planKind'];
  hardware: Subscription['hardware'];
  ticketStatus: Subscription['ticketStatus'];
};

function toSubscription(row: JoinedRow, today: string): Subscription {
  const s = row.subscription;
  const status = effectiveStatus(s, today);
  return {
    id: s.id,
    saleId: s.saleId,
    customerId: s.customerId,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    planId: s.planId,
    planName: row.planName,
    planKind: row.planKind,
    hardware: row.hardware,
    vehicleNumber: s.vehicleNumber,
    ticketId: s.ticketId,
    ticketStatus: row.ticketStatus,
    status,
    price: s.price,
    startsOn: s.startsOn,
    endsOn: s.endsOn,
    daysLeft:
      s.endsOn && (status === 'ACTIVE' || status === 'EXPIRED')
        ? daysBetween(today, s.endsOn)
        : null,
    cancelReason: s.cancelReason,
    createdAt: s.createdAt.toISOString(),
  };
}

function joined(db: Db) {
  return db
    .select(columns)
    .from(subscriptions)
    .innerJoin(customers, eq(customers.id, subscriptions.customerId))
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .leftJoin(tickets, eq(tickets.id, subscriptions.ticketId));
}

/** The subscriptions of one sale, in the order the vehicles were entered. */
export async function subscriptionsOfSale(
  db: Db,
  saleId: number,
  now: Date,
): Promise<Subscription[]> {
  const today = businessDate(now);
  const rows = await joined(db)
    .where(eq(subscriptions.saleId, saleId))
    .orderBy(asc(subscriptions.createdAt), asc(subscriptions.vehicleNumber));
  return rows.map((row) => toSubscription(row, today));
}

async function countByStatus(
  db: Db,
  today: string,
  kind: PlanKind | undefined,
): Promise<SubscriptionCounts> {
  const soon = addDays(today, EXPIRING_SOON_DAYS);
  const week = addDays(today, EXPIRING_THIS_WEEK_DAYS);
  const [row] = await db
    .select({
      pendingInstall:
        sql<number>`count(*) filter (where ${subscriptions.status} = 'PENDING_INSTALL')`.mapWith(
          Number,
        ),
      active:
        sql<number>`count(*) filter (where ${subscriptions.status} = 'ACTIVE' and (${subscriptions.endsOn} is null or ${subscriptions.endsOn} >= ${today}))`.mapWith(
          Number,
        ),
      expiringSoon:
        sql<number>`count(*) filter (where ${subscriptions.status} = 'ACTIVE' and ${subscriptions.endsOn} >= ${today} and ${subscriptions.endsOn} <= ${soon})`.mapWith(
          Number,
        ),
      expiringThisWeek:
        sql<number>`count(*) filter (where ${subscriptions.status} = 'ACTIVE' and ${subscriptions.endsOn} >= ${today} and ${subscriptions.endsOn} <= ${week})`.mapWith(
          Number,
        ),
      expired:
        sql<number>`count(*) filter (where ${subscriptions.status} = 'ACTIVE' and ${subscriptions.endsOn} < ${today})`.mapWith(
          Number,
        ),
      cancelled: sql<number>`count(*) filter (where ${subscriptions.status} = 'CANCELLED')`.mapWith(
        Number,
      ),
    })
    .from(subscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .where(kind ? eq(subscriptionPlans.kind, kind) : undefined);
  return (
    row ?? {
      pendingInstall: 0,
      active: 0,
      expiringSoon: 0,
      expiringThisWeek: 0,
      expired: 0,
      cancelled: 0,
    }
  );
}

/**
 * Every subscription for the admin's Subscriptions page. Lists about time (expiring soon,
 * active, expired) are ordered by end date, soonest first; the rest newest first.
 */
export async function listSubscriptions(ctx: Ctx, query: ListQuery): Promise<SubscriptionList> {
  for (const key of ['planId', 'customerId'] as const) {
    const id = query[key];
    if (id && !isUuid(id)) throw fieldError(key, 'Not a valid id');
  }
  const today = businessDate(ctx.clock.now());
  const where = and(
    query.q ? searchFilter(query.q) : undefined,
    query.status ? statusFilter(query.status, today) : undefined,
    query.expiringWithinDays ? expiringFilter(today, query.expiringWithinDays) : undefined,
    query.planId ? eq(subscriptions.planId, query.planId) : undefined,
    query.customerId ? eq(subscriptions.customerId, query.customerId) : undefined,
    query.kind ? eq(subscriptionPlans.kind, query.kind) : undefined,
  );
  const byEndDate =
    query.expiringWithinDays !== undefined ||
    query.status === 'ACTIVE' ||
    query.status === 'EXPIRED';

  const [totals] = await ctx.db
    .select({ total: count() })
    .from(subscriptions)
    .innerJoin(customers, eq(customers.id, subscriptions.customerId))
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .where(where);
  const rows = await joined(ctx.db)
    .where(where)
    .orderBy(
      ...(byEndDate
        ? [asc(subscriptions.endsOn), asc(subscriptions.vehicleNumber)]
        : [desc(subscriptions.createdAt), asc(subscriptions.vehicleNumber)]),
    )
    .limit(query.pageSize)
    .offset(pageOffset(query));

  return {
    items: rows.map((row) => toSubscription(row, today)),
    total: totals?.total ?? 0,
    counts: await countByStatus(ctx.db, today, query.kind),
  };
}

/* -------------------------------------------------------------------------- */
/* Admin actions on one subscription                                          */
/* -------------------------------------------------------------------------- */

async function getSubscription(db: Db, id: string, today: string): Promise<Subscription> {
  const [row] = await joined(db).where(eq(subscriptions.id, id));
  if (!row) throw notFound('Subscription not found');
  return toSubscription(row, today);
}

/** Locks the row and returns it with its effective status. */
async function lockSubscription(tx: Ctx, id: string, today: string) {
  if (!isUuid(id)) throw notFound('Subscription not found');
  const [row] = await tx.db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.id, id))
    .for('update');
  if (!row) throw notFound('Subscription not found');
  const status = effectiveStatus(row, today);
  if (status === 'PENDING_INSTALL') {
    throw invalidState(
      'This subscription is waiting for its installation. Change or cancel the installation ticket instead.',
    );
  }
  if (status === 'CANCELLED') throw invalidState('This subscription is cancelled.');
  return { row, status };
}

/**
 * Adds days of cover. An expired subscription restarts from today, so the days are not lost
 * to the gap since it ended.
 */
export async function extendSubscription(
  ctx: Ctx,
  id: string,
  body: z.output<typeof ExtendSubscriptionBody>,
): Promise<Subscription> {
  return inTransaction(ctx, async (tx) => {
    const today = businessDate(tx.clock.now());
    const { row } = await lockSubscription(tx, id, today);
    if (!row.endsOn) throw invalidState('This subscription is lifetime: it never ends.');
    const yesterday = addDays(today, -1);
    const from = row.endsOn < yesterday ? yesterday : row.endsOn;
    await tx.db
      .update(subscriptions)
      .set({ endsOn: addDays(from, body.days), updatedAt: tx.clock.now() })
      .where(eq(subscriptions.id, row.id));
    return getSubscription(tx.db, row.id, today);
  });
}

/** Removes the end date: cover never runs out. */
export async function makeSubscriptionLifetime(ctx: Ctx, id: string): Promise<Subscription> {
  return inTransaction(ctx, async (tx) => {
    const today = businessDate(tx.clock.now());
    const { row } = await lockSubscription(tx, id, today);
    if (!row.endsOn) throw invalidState('This subscription is already lifetime.');
    await tx.db
      .update(subscriptions)
      .set({ endsOn: null, updatedAt: tx.clock.now() })
      .where(eq(subscriptions.id, row.id));
    return getSubscription(tx.db, row.id, today);
  });
}

/** Stops an active subscription now, keeping the reason. */
export async function cancelSubscription(
  ctx: Ctx,
  id: string,
  body: z.output<typeof CancelSubscriptionBody>,
): Promise<Subscription> {
  return inTransaction(ctx, async (tx) => {
    const today = businessDate(tx.clock.now());
    const { row, status } = await lockSubscription(tx, id, today);
    if (status === 'EXPIRED') {
      throw invalidState('This subscription has already expired, so there is nothing to cancel.');
    }
    const now = tx.clock.now();
    await tx.db
      .update(subscriptions)
      .set({ status: 'CANCELLED', cancelReason: body.reason, cancelledAt: now, updatedAt: now })
      .where(eq(subscriptions.id, row.id));
    return getSubscription(tx.db, row.id, today);
  });
}
