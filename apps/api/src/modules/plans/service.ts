import {
  type CreatePlanBody,
  type PlanList,
  type PlanListQuery,
  planProblems,
  type SubscriptionPlan,
  type UpdatePlanBody,
} from '@fsm/contract';
import { and, asc, count, desc, eq, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Ctx } from '../../core/context';
import { AppError, fieldError, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import type { Db } from '../../db/client';
import { type SubscriptionPlanRow, subscriptionPlans, subscriptions } from '../../db/schema';

type NewPlan = z.output<typeof CreatePlanBody>;
type PlanPatch = z.output<typeof UpdatePlanBody>;

function toPlan(row: SubscriptionPlanRow, subscriptionCount: number): SubscriptionPlan {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    price: row.price,
    lifetime: row.lifetime,
    validityDays: row.validityDays,
    renewalPrice: row.renewalPrice,
    description: row.description,
    active: row.active,
    hardware: row.hardware,
    installationCharge: row.installationCharge,
    maxUsers: row.maxUsers,
    ewayFetchLimitPerTruck: row.ewayFetchLimitPerTruck,
    ewayRenewalPeriod: row.ewayRenewalPeriod,
    gstFilingsQuota: row.gstFilingsQuota,
    subscriptionCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type PlanValues = Omit<typeof subscriptionPlans.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;

/**
 * The columns of a plan, with the fields that do not apply to its kind cleared, so a device
 * plan never carries software quotas and a lifetime plan never carries a validity.
 */
function tidy(plan: PlanValues): PlanValues {
  const device = plan.kind === 'DEVICE';
  return {
    ...plan,
    description: plan.description || null,
    validityDays: plan.lifetime ? null : plan.validityDays,
    renewalPrice: plan.lifetime ? null : plan.renewalPrice,
    hardware: device ? plan.hardware : null,
    installationCharge: device ? (plan.installationCharge ?? 0) : 0,
    maxUsers: device ? null : plan.maxUsers,
    ewayFetchLimitPerTruck: device ? null : plan.ewayFetchLimitPerTruck,
    ewayRenewalPeriod: device ? null : plan.ewayRenewalPeriod,
    gstFilingsQuota: device ? null : plan.gstFilingsQuota,
  };
}

function assertComplete(plan: PlanValues): void {
  const problems = planProblems({
    kind: plan.kind ?? 'DEVICE',
    lifetime: plan.lifetime ?? false,
    validityDays: plan.validityDays ?? null,
    hardware: plan.hardware ?? null,
    maxUsers: plan.maxUsers ?? null,
  });
  if (problems.length === 0) return;
  throw new AppError('VALIDATION_ERROR', 'Some details need fixing', {
    fieldErrors: Object.fromEntries(problems.map((p) => [p.field, [p.message]])),
    formErrors: [],
  });
}

async function countSubscriptions(db: Db, planId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(subscriptions)
    .where(eq(subscriptions.planId, planId));
  return row?.total ?? 0;
}

/** Plan by id, or 404. */
export async function requirePlan(db: Db, id: string): Promise<SubscriptionPlanRow> {
  const [row] = isUuid(id)
    ? await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id))
    : [];
  if (!row) throw notFound('No such plan');
  return row;
}

async function assertNameFree(db: Db, name: string, exceptId?: string): Promise<void> {
  const [clash] = await db
    .select({ id: subscriptionPlans.id })
    .from(subscriptionPlans)
    .where(
      and(
        sql`lower(${subscriptionPlans.name}) = ${name.toLowerCase()}`,
        exceptId ? ne(subscriptionPlans.id, exceptId) : undefined,
      ),
    );
  if (clash) throw fieldError('name', 'A plan with this name already exists');
}

/** Active plans first, then by name. */
export async function listPlans(
  ctx: Ctx,
  query: z.output<typeof PlanListQuery>,
): Promise<PlanList> {
  const rows = await ctx.db
    .select({ plan: subscriptionPlans, sold: count(subscriptions.id) })
    .from(subscriptionPlans)
    .leftJoin(subscriptions, eq(subscriptions.planId, subscriptionPlans.id))
    .where(query.activeOnly ? eq(subscriptionPlans.active, true) : undefined)
    .groupBy(subscriptionPlans.id)
    .orderBy(desc(subscriptionPlans.active), asc(subscriptionPlans.name));
  return { items: rows.map((row) => toPlan(row.plan, row.sold)) };
}

export async function createPlan(ctx: Ctx, body: NewPlan): Promise<SubscriptionPlan> {
  await assertNameFree(ctx.db, body.name);
  const values = tidy({
    name: body.name,
    kind: body.kind,
    price: body.price,
    lifetime: body.lifetime,
    validityDays: body.validityDays ?? null,
    renewalPrice: body.renewalPrice ?? null,
    description: body.description ?? null,
    active: body.active,
    hardware: body.hardware ?? null,
    installationCharge: body.installationCharge,
    maxUsers: body.maxUsers ?? null,
    ewayFetchLimitPerTruck: body.ewayFetchLimitPerTruck ?? null,
    ewayRenewalPeriod: body.ewayRenewalPeriod ?? null,
    gstFilingsQuota: body.gstFilingsQuota ?? null,
  });
  assertComplete(values);
  const now = ctx.clock.now();
  const [row] = await ctx.db
    .insert(subscriptionPlans)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  if (!row) throw new Error('Plan insert returned no row');
  return toPlan(row, 0);
}

/**
 * Change a plan. Subscriptions already sold keep the price and dates they were sold with, so
 * a change applies to later sales. Once sold, a plan keeps its kind and hardware, since
 * tickets and subscriptions were made from them.
 */
export async function updatePlan(
  ctx: Ctx,
  id: string,
  patch: PlanPatch,
): Promise<SubscriptionPlan> {
  const plan = await requirePlan(ctx.db, id);
  const sold = await countSubscriptions(ctx.db, id);
  if (patch.name !== undefined) await assertNameFree(ctx.db, patch.name, id);
  if (sold > 0 && patch.kind !== undefined && patch.kind !== plan.kind) {
    throw fieldError(
      'kind',
      'This plan has been sold, so its type cannot change. Add a new plan instead.',
    );
  }
  if (sold > 0 && patch.hardware !== undefined && patch.hardware !== plan.hardware) {
    throw fieldError(
      'hardware',
      'This plan has been sold, so its hardware cannot change. Add a new plan instead.',
    );
  }
  const { id: _id, createdAt: _created, updatedAt: _updated, ...current } = plan;
  const values = tidy({ ...current, ...patch });
  assertComplete(values);
  const [row] = await ctx.db
    .update(subscriptionPlans)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(eq(subscriptionPlans.id, id))
    .returning();
  if (!row) throw notFound('No such plan');
  return toPlan(row, sold);
}
