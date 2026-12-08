import type {
  CreateTechnicianBody,
  CurrentUser,
  MyStats,
  Technician,
  TechnicianListQuery,
  UpdateTechnicianBody,
} from '@fsm/contract';
import { and, asc, count, desc, eq, gt, gte, inArray, ne } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { fieldError, notFound, unauthenticated } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { startOfBusinessMonth } from '../../core/time';
import type { Db } from '../../db/client';
import { devices, jobOffers, tickets, type UserRow, users } from '../../db/schema';
import { hashPassword, toCurrentUser, toUser } from '../auth/service';
import { offerOpenTicketsTo } from '../dispatch/service';

type NewTechnician = z.output<typeof CreateTechnicianBody>;
type Workload = Pick<Technician, 'openTickets' | 'inReviewTickets' | 'closedTickets'>;

const NO_WORK: Workload = { openTickets: 0, inReviewTickets: 0, closedTickets: 0 };

/** Ticket counts per technician. "Open" is work on their plate: assigned, in progress, rework. */
async function workloadByTechnician(db: Db): Promise<Map<string, Workload>> {
  const rows = await db
    .select({ assigneeId: tickets.assigneeId, status: tickets.status, total: count() })
    .from(tickets)
    .where(inArray(tickets.status, ['ASSIGNED', 'IN_PROGRESS', 'REWORK', 'IN_REVIEW', 'CLOSED']))
    .groupBy(tickets.assigneeId, tickets.status);

  const workload = new Map<string, Workload>();
  for (const row of rows) {
    if (!row.assigneeId) continue;
    const entry = workload.get(row.assigneeId) ?? { ...NO_WORK };
    if (row.status === 'IN_REVIEW') entry.inReviewTickets += row.total;
    else if (row.status === 'CLOSED') entry.closedTickets += row.total;
    else entry.openTickets += row.total;
    workload.set(row.assigneeId, entry);
  }
  return workload;
}

async function devicesHeldByTechnician(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ holderId: devices.holderId, total: count() })
    .from(devices)
    .where(eq(devices.status, 'WITH_TECHNICIAN'))
    .groupBy(devices.holderId);
  return new Map(rows.flatMap((row) => (row.holderId ? [[row.holderId, row.total]] : [])));
}

/** Roster of technicians with their online status and workload: active ones unless asked. */
export async function listTechnicians(
  ctx: Ctx,
  query: z.output<typeof TechnicianListQuery>,
): Promise<{ items: Technician[] }> {
  const roster = await ctx.db
    .select()
    .from(users)
    .where(
      and(eq(users.role, 'TECHNICIAN'), query.includeBlocked ? undefined : eq(users.active, true)),
    )
    .orderBy(desc(users.active), asc(users.name));
  const workload = await workloadByTechnician(ctx.db);
  const held = await devicesHeldByTechnician(ctx.db);

  return {
    items: roster.map((technician) => ({
      ...toUser(technician),
      ...(workload.get(technician.id) ?? NO_WORK),
      devicesHeld: held.get(technician.id) ?? 0,
      active: technician.active,
    })),
  };
}

/** Phone and email each belong to one user, staff included. */
async function assertContactFree(
  db: Db,
  contact: { phone?: string | undefined; email?: string | undefined },
  exceptId?: string,
): Promise<void> {
  const others = (column: typeof users.phone | typeof users.email, value: string) =>
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(column, value), exceptId ? ne(users.id, exceptId) : undefined))
      .limit(1);
  if (contact.phone && (await others(users.phone, contact.phone)).length > 0) {
    throw fieldError('phone', 'A user with this phone number already exists');
  }
  if (contact.email && (await others(users.email, contact.email)).length > 0) {
    throw fieldError('email', 'A user with this email address already exists');
  }
}

/** Onboard a technician. They start offline and go online from the app's Account tab. */
export async function createTechnician(ctx: Ctx, body: NewTechnician): Promise<Technician> {
  await assertContactFree(ctx.db, body);
  const [created] = await ctx.db
    .insert(users)
    .values({
      role: 'TECHNICIAN',
      name: body.name,
      phone: body.phone,
      email: body.email,
      city: body.city,
      passwordHash: body.password ? await hashPassword(body.password) : null,
      isOnline: false,
      createdAt: ctx.clock.now(),
    })
    .onConflictDoNothing({ target: users.phone })
    .returning();
  if (!created) throw fieldError('phone', 'A user with this phone number already exists');
  return { ...toUser(created), ...NO_WORK, devicesHeld: 0, active: true };
}

/**
 * Change a technician's details, or block them. A blocked technician is signed out at once
 * (every request checks `active`), goes offline and is offered no more jobs; work already on
 * their plate stays with them until it is reassigned.
 */
export async function updateTechnician(
  ctx: Ctx,
  id: string,
  body: z.output<typeof UpdateTechnicianBody>,
): Promise<Technician> {
  if (!isUuid(id)) throw notFound('No such technician');
  const [before] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.id, id), eq(users.role, 'TECHNICIAN')));
  if (!before) throw notFound('No such technician');

  await assertContactFree(ctx.db, body, id);

  await ctx.db
    .update(users)
    .set({
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
      ...(body.email !== undefined ? { email: body.email } : {}),
      ...(body.city !== undefined ? { city: body.city } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
      ...(body.active === false ? { isOnline: false } : {}),
    })
    .where(eq(users.id, id));

  const { items } = await listTechnicians(ctx, { includeBlocked: true });
  const updated = items.find((t) => t.id === id);
  if (!updated) throw notFound('No such technician');
  return updated;
}

/**
 * The admin sets a technician's password for email sign-in. Any password email link still
 * open stops working.
 */
export async function setTechnicianPassword(
  ctx: Ctx,
  id: string,
  password: string,
): Promise<{ ok: true }> {
  if (!isUuid(id)) throw notFound('No such technician');
  const [updated] = await ctx.db
    .update(users)
    .set({
      passwordHash: await hashPassword(password),
      passwordResetHash: null,
      passwordResetExpiresAt: null,
    })
    .where(and(eq(users.id, id), eq(users.role, 'TECHNICIAN')))
    .returning({ id: users.id });
  if (!updated) throw notFound('No such technician');
  return { ok: true };
}

/** Going online also catches the technician up on unclaimed jobs in their city. */
export async function setAvailability(
  ctx: Ctx,
  actor: Actor,
  isOnline: boolean,
): Promise<CurrentUser> {
  return inTransaction(ctx, async (tx) => {
    const [updated] = await tx.db
      .update(users)
      .set({ isOnline })
      .where(eq(users.id, actor.id))
      .returning();
    if (!updated) throw unauthenticated();
    if (isOnline) await offerOpenTicketsTo(tx, updated);
    return toCurrentUser(tx.db, updated);
  });
}

async function countMyTickets(
  db: Db,
  technician: Pick<UserRow, 'id'>,
  statuses: Array<(typeof tickets.status.enumValues)[number]>,
  closedSince?: Date,
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(tickets)
    .where(
      and(
        eq(tickets.assigneeId, technician.id),
        inArray(tickets.status, statuses),
        closedSince ? gte(tickets.closedAt, closedSince) : undefined,
      ),
    );
  return row?.total ?? 0;
}

/** Account tab counters. `open`, `inReview` and `rework` do not overlap. */
export async function getMyStats(ctx: Ctx, actor: Actor): Promise<MyStats> {
  const now = ctx.clock.now();
  const [offers] = await ctx.db
    .select({ total: count() })
    .from(jobOffers)
    .innerJoin(tickets, eq(tickets.id, jobOffers.ticketId))
    .where(
      and(
        eq(jobOffers.technicianId, actor.id),
        eq(jobOffers.status, 'PENDING'),
        gt(jobOffers.expiresAt, now),
        eq(tickets.status, 'OPEN'),
      ),
    );

  return {
    open: await countMyTickets(ctx.db, actor, ['ASSIGNED', 'IN_PROGRESS']),
    inReview: await countMyTickets(ctx.db, actor, ['IN_REVIEW']),
    rework: await countMyTickets(ctx.db, actor, ['REWORK']),
    closedThisMonth: await countMyTickets(ctx.db, actor, ['CLOSED'], startOfBusinessMonth(now)),
    closedTotal: await countMyTickets(ctx.db, actor, ['CLOSED']),
    pendingOffers: offers?.total ?? 0,
  };
}
