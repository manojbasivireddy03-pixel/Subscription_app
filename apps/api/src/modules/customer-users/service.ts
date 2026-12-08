import {
  type CreateCustomerUserBody,
  type CustomerSeats,
  type CustomerUser,
  type CustomerUserList,
  type CustomerUserListQuery,
  type UpdateCustomerUserBody,
} from '@fsm/contract';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { fieldError, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { likePattern, pageOffset } from '../../core/sql';
import { businessDate } from '../../core/time';
import type { Db } from '../../db/client';
import {
  type CustomerUserRow,
  customers,
  customerUsers,
  subscriptionPlans,
  subscriptions,
} from '../../db/schema';

type NewUser = z.output<typeof CreateCustomerUserBody>;
type UserPatch = z.output<typeof UpdateCustomerUserBody>;
type ListQuery = z.output<typeof CustomerUserListQuery>;
type Seats = Pick<CustomerSeats, 'allowed' | 'used'>;

/* ----------------------------------- seats ---------------------------------- */

/** Software subscriptions of these customers that are active today, with their user limits. */
async function activeSoftwarePlans(db: Db, customerIds: string[], today: string) {
  if (customerIds.length === 0) return [];
  return db
    .select({
      customerId: subscriptions.customerId,
      name: subscriptionPlans.name,
      maxUsers: subscriptionPlans.maxUsers,
      endsOn: subscriptions.endsOn,
    })
    .from(subscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .where(
      and(
        inArray(subscriptions.customerId, customerIds),
        eq(subscriptionPlans.kind, 'SOFTWARE'),
        eq(subscriptions.status, 'ACTIVE'),
        or(isNull(subscriptions.endsOn), gte(subscriptions.endsOn, today)),
      ),
    )
    .orderBy(sql`${subscriptions.endsOn} asc nulls last`);
}

async function activeUserCounts(db: Db, customerIds: string[]): Promise<Map<string, number>> {
  if (customerIds.length === 0) return new Map();
  const rows = await db
    .select({ customerId: customerUsers.customerId, used: count() })
    .from(customerUsers)
    .where(and(inArray(customerUsers.customerId, customerIds), eq(customerUsers.active, true)))
    .groupBy(customerUsers.customerId);
  return new Map(rows.map((row) => [row.customerId, row.used]));
}

/** Seats of several customers at once, for a page of users. */
async function seatsOf(db: Db, customerIds: string[], now: Date): Promise<Map<string, Seats>> {
  const ids = [...new Set(customerIds)];
  const [plans, used] = await Promise.all([
    activeSoftwarePlans(db, ids, businessDate(now)),
    activeUserCounts(db, ids),
  ]);
  const out = new Map<string, Seats>(
    ids.map((id) => [id, { allowed: 0, used: used.get(id) ?? 0 }]),
  );
  for (const plan of plans) {
    const seats = out.get(plan.customerId);
    if (seats) seats.allowed += plan.maxUsers ?? 0;
  }
  return out;
}

export async function getSeats(ctx: Ctx, customerId: string): Promise<CustomerSeats> {
  await requireCustomer(ctx.db, customerId, 'id');
  const [plans, used] = await Promise.all([
    activeSoftwarePlans(ctx.db, [customerId], businessDate(ctx.clock.now())),
    activeUserCounts(ctx.db, [customerId]),
  ]);
  return {
    customerId,
    allowed: plans.reduce((sum, plan) => sum + (plan.maxUsers ?? 0), 0),
    used: used.get(customerId) ?? 0,
    plans: plans.map((plan) => ({
      name: plan.name,
      maxUsers: plan.maxUsers ?? 0,
      endsOn: plan.endsOn,
    })),
  };
}

async function requireCustomer(db: Db, id: string, field = 'customerId') {
  const [row] = isUuid(id) ? await db.select().from(customers).where(eq(customers.id, id)) : [];
  if (!row)
    throw field === 'id' ? notFound('No such customer') : fieldError(field, 'No such customer');
  return row;
}

/**
 * One more active user must fit in the customer's seats. The customer row is locked so two
 * admins cannot both take the last seat.
 */
async function assertSeatFree(tx: Ctx, customerId: string, customerName: string): Promise<void> {
  await tx.db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
    .for('update');
  const seats = await getSeats(tx, customerId);
  if (seats.allowed === 0) {
    throw fieldError(
      'customerId',
      `${customerName} has no active software plan, so it cannot have users. Sell them a software plan first.`,
    );
  }
  if (seats.used >= seats.allowed) {
    throw fieldError(
      'customerId',
      `${customerName} already has ${seats.used} of ${seats.allowed} active users. Deactivate a user or sell a plan with more users.`,
    );
  }
}

/* ----------------------------------- users ---------------------------------- */

async function assertEmailFree(db: Db, email: string, exceptId?: string): Promise<void> {
  const [clash] = await db
    .select({ id: customerUsers.id })
    .from(customerUsers)
    .where(
      and(eq(customerUsers.email, email), exceptId ? ne(customerUsers.id, exceptId) : undefined),
    );
  if (clash) throw fieldError('email', 'A user with this email already exists');
}

async function toCustomerUsers(
  db: Db,
  rows: Array<{ user: CustomerUserRow; customerName: string }>,
  now: Date,
): Promise<CustomerUser[]> {
  const seats = await seatsOf(
    db,
    rows.map((row) => row.user.customerId),
    now,
  );
  return rows.map(({ user, customerName }) => ({
    id: user.id,
    customerId: user.customerId,
    customerName,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    role: user.role,
    active: user.active,
    seats: seats.get(user.customerId) ?? { allowed: 0, used: 0 },
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  }));
}

async function getUser(db: Db, id: string, now: Date): Promise<CustomerUser> {
  const rows = isUuid(id)
    ? await db
        .select({ user: customerUsers, customerName: customers.name })
        .from(customerUsers)
        .innerJoin(customers, eq(customers.id, customerUsers.customerId))
        .where(eq(customerUsers.id, id))
    : [];
  if (rows.length === 0) throw notFound('No such user');
  const [user] = await toCustomerUsers(db, rows, now);
  if (!user) throw notFound('No such user');
  return user;
}

export async function listCustomerUsers(ctx: Ctx, query: ListQuery): Promise<CustomerUserList> {
  if (query.customerId && !isUuid(query.customerId))
    throw fieldError('customerId', 'Not a valid id');
  const where = and(
    query.q
      ? or(
          ilike(customerUsers.fullName, likePattern(query.q)),
          ilike(customerUsers.email, likePattern(query.q)),
          ilike(customers.name, likePattern(query.q)),
          ilike(customers.companyName, likePattern(query.q)),
        )
      : undefined,
    query.customerId ? eq(customerUsers.customerId, query.customerId) : undefined,
    query.role ? eq(customerUsers.role, query.role) : undefined,
    query.status ? eq(customerUsers.active, query.status === 'ACTIVE') : undefined,
  );
  const base = () =>
    ctx.db
      .select({ user: customerUsers, customerName: customers.name })
      .from(customerUsers)
      .innerJoin(customers, eq(customers.id, customerUsers.customerId));
  const [[totals], rows, [counts]] = await Promise.all([
    ctx.db
      .select({ total: count() })
      .from(customerUsers)
      .innerJoin(customers, eq(customers.id, customerUsers.customerId))
      .where(where),
    base()
      .where(where)
      .orderBy(asc(customers.name), desc(customerUsers.active), asc(customerUsers.fullName))
      .limit(query.pageSize)
      .offset(pageOffset(query)),
    ctx.db
      .select({
        active: sql<number>`count(*) filter (where ${customerUsers.active})`.mapWith(Number),
        inactive: sql<number>`count(*) filter (where not ${customerUsers.active})`.mapWith(Number),
      })
      .from(customerUsers),
  ]);
  return {
    items: await toCustomerUsers(ctx.db, rows, ctx.clock.now()),
    total: totals?.total ?? 0,
    counts: counts ?? { active: 0, inactive: 0 },
  };
}

export async function createCustomerUser(
  ctx: Ctx,
  actor: Actor,
  body: NewUser,
): Promise<CustomerUser> {
  const id = await inTransaction(ctx, async (tx) => {
    const customer = await requireCustomer(tx.db, body.customerId);
    await assertEmailFree(tx.db, body.email);
    if (body.active) await assertSeatFree(tx, customer.id, customer.name);
    const now = tx.clock.now();
    const [row] = await tx.db
      .insert(customerUsers)
      .values({
        customerId: customer.id,
        fullName: body.fullName,
        email: body.email,
        phone: body.phone || null,
        role: body.role,
        active: body.active,
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('Customer user insert returned no row');
    return row.id;
  });
  return getUser(ctx.db, id, ctx.clock.now());
}

/** Change a user. Turning an inactive user back on needs a free seat, as adding one does. */
export async function updateCustomerUser(
  ctx: Ctx,
  id: string,
  patch: UserPatch,
): Promise<CustomerUser> {
  await inTransaction(ctx, async (tx) => {
    const [before] = isUuid(id)
      ? await tx.db.select().from(customerUsers).where(eq(customerUsers.id, id))
      : [];
    if (!before) throw notFound('No such user');
    if (patch.email !== undefined) await assertEmailFree(tx.db, patch.email, id);
    if (patch.active === true && !before.active) {
      const customer = await requireCustomer(tx.db, before.customerId);
      await assertSeatFree(tx, customer.id, customer.name);
    }
    await tx.db
      .update(customerUsers)
      .set({
        ...patch,
        ...(patch.phone !== undefined ? { phone: patch.phone || null } : {}),
        updatedAt: tx.clock.now(),
      })
      .where(eq(customerUsers.id, id));
  });
  return getUser(ctx.db, id, ctx.clock.now());
}
