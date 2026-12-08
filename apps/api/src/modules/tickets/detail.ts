import type { BoundDevice, Photo, TicketDetail, TicketEvent, TicketReview } from '@fsm/contract';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { Actor } from '../../core/auth';
import type { Ctx } from '../../core/context';
import type { Db } from '../../db/client';
import {
  devices,
  subscriptions,
  ticketDevices,
  ticketEvents,
  ticketPhotos,
  ticketReviews,
  type TicketRow,
  ticketSteps,
  type TicketStepRow,
  users,
} from '../../db/schema';
import { toPhoto } from '../photos/mapper';
import { requireTicket } from './access';
import { toTicketDetail } from './mapper';

type Person = { id: string; name: string; phone: string | null; email: string | null };

async function loadPeople(db: Db, ids: Array<string | null>): Promise<Map<string, Person>> {
  const wanted = ids.filter((id): id is string => id !== null);
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name, phone: users.phone, email: users.email })
    .from(users)
    .where(inArray(users.id, wanted));
  return new Map(rows.map((row) => [row.id, row]));
}

export function loadSteps(db: Db, ticketId: number): Promise<TicketStepRow[]> {
  return db
    .select()
    .from(ticketSteps)
    .where(eq(ticketSteps.ticketId, ticketId))
    .orderBy(asc(ticketSteps.workflowPosition), asc(ticketSteps.position));
}

async function loadPhotos(ctx: Ctx, ticketId: number): Promise<Photo[]> {
  const rows = await ctx.db
    .select()
    .from(ticketPhotos)
    .where(eq(ticketPhotos.ticketId, ticketId))
    .orderBy(asc(ticketPhotos.createdAt), asc(ticketPhotos.slot));
  return rows.map((row) => toPhoto(row, ctx.signer));
}

function loadBoundDevices(db: Db, ticketId: number): Promise<BoundDevice[]> {
  return db
    .select({
      workflow: ticketDevices.workflow,
      identifier: devices.identifier,
      type: devices.type,
    })
    .from(ticketDevices)
    .innerJoin(devices, eq(devices.id, ticketDevices.deviceId))
    .where(eq(ticketDevices.ticketId, ticketId))
    .orderBy(asc(ticketDevices.workflow));
}

async function loadLatestReview(db: Db, ticketId: number): Promise<TicketReview | null> {
  const [row] = await db
    .select({
      decision: ticketReviews.decision,
      note: ticketReviews.note,
      reviewerName: users.name,
      createdAt: ticketReviews.createdAt,
    })
    .from(ticketReviews)
    .leftJoin(users, eq(users.id, ticketReviews.reviewerId))
    .where(eq(ticketReviews.ticketId, ticketId))
    .orderBy(desc(ticketReviews.id))
    .limit(1);
  if (!row) return null;
  return {
    decision: row.decision,
    note: row.note,
    reviewerName: row.reviewerName,
    reviewedAt: row.createdAt.toISOString(),
  };
}

/** The sale that raised the ticket, through the subscription it installs. */
async function loadSaleId(db: Db, ticketId: number): Promise<number | null> {
  const [row] = await db
    .select({ saleId: subscriptions.saleId })
    .from(subscriptions)
    .where(eq(subscriptions.ticketId, ticketId))
    .limit(1);
  return row?.saleId ?? null;
}

async function loadTimeline(db: Db, ticketId: number): Promise<TicketEvent[]> {
  const rows = await db
    .select({
      id: ticketEvents.id,
      type: ticketEvents.type,
      actorName: users.name,
      message: ticketEvents.message,
      createdAt: ticketEvents.createdAt,
    })
    .from(ticketEvents)
    .leftJoin(users, eq(users.id, ticketEvents.actorId))
    .where(eq(ticketEvents.ticketId, ticketId))
    .orderBy(asc(ticketEvents.id));
  return rows.map((row) => ({
    id: String(row.id),
    type: row.type,
    actorName: row.actorName,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** Assemble the full ticket as `viewer` is allowed to see it. Does not check access. */
export async function buildTicketDetail(
  ctx: Ctx,
  ticket: TicketRow,
  viewer: Actor,
): Promise<TicketDetail> {
  // One after another on purpose: inside a transaction all of these share a single connection.
  const people = await loadPeople(ctx.db, [ticket.assigneeId, ticket.croId]);
  const steps = await loadSteps(ctx.db, ticket.id);
  const photos = await loadPhotos(ctx, ticket.id);
  const bound = await loadBoundDevices(ctx.db, ticket.id);
  const review = await loadLatestReview(ctx.db, ticket.id);
  const events = await loadTimeline(ctx.db, ticket.id);
  const saleId = await loadSaleId(ctx.db, ticket.id);

  return toTicketDetail(
    {
      ticket,
      assigneeName: (ticket.assigneeId && people.get(ticket.assigneeId)?.name) || null,
      cro: (ticket.croId && people.get(ticket.croId)) || null,
      steps,
      photos,
      devices: bound,
      review,
      events,
      saleId,
    },
    viewer,
  );
}

export async function loadTicketDetail(
  ctx: Ctx,
  ticketId: number,
  viewer: Actor,
): Promise<TicketDetail> {
  return buildTicketDetail(ctx, await requireTicket(ctx.db, ticketId), viewer);
}
