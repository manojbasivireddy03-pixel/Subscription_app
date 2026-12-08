import type {
  Notification,
  NotificationKind,
  NotificationList,
  NotificationListQuery,
} from '@fsm/contract';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import type { Ctx } from '../../core/context';
import { notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { type NotificationRow, notifications, users } from '../../db/schema';
import { notifyNotificationCreated } from '../realtime/notify';

type ListQuery = z.output<typeof NotificationListQuery>;

export interface NotificationInput {
  kind: NotificationKind;
  title: string;
  body: string;
  ticketId?: number | null;
  saleId?: number | null;
}

export function toNotification(row: NotificationRow): Notification {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    ticketId: row.ticketId,
    saleId: row.saleId,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Store an alert for each recipient and push it to them live. Inside a transaction the push
 * goes out only once it commits, so nobody is told about something that was rolled back.
 */
export async function notify(
  ctx: Ctx,
  recipientIds: readonly (string | null | undefined)[],
  input: NotificationInput,
): Promise<void> {
  const recipients = [...new Set(recipientIds.filter((id): id is string => Boolean(id)))];
  if (recipients.length === 0) return;
  const createdAt = ctx.clock.now();
  const rows = await ctx.db
    .insert(notifications)
    .values(
      recipients.map((recipientId) => ({
        recipientId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        ticketId: input.ticketId ?? null,
        saleId: input.saleId ?? null,
        createdAt,
      })),
    )
    .returning();
  for (const row of rows) notifyNotificationCreated(ctx, row.recipientId, toNotification(row));
}

/** Every active admin: dispatch is a shared desk, so all of them hear about it. */
async function activeAdminIds(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.active, true)));
  return rows.map((row) => row.id);
}

export async function notifyAdmins(ctx: Ctx, input: NotificationInput): Promise<void> {
  await notify(ctx, await activeAdminIds(ctx), input);
}

export async function listNotifications(
  ctx: Ctx,
  actor: Actor,
  query: ListQuery,
): Promise<NotificationList> {
  const mine = eq(notifications.recipientId, actor.id);
  const rows = await ctx.db
    .select()
    .from(notifications)
    .where(and(mine, query.unreadOnly ? isNull(notifications.readAt) : undefined))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(query.limit);
  const [unread] = await ctx.db
    .select({ total: count() })
    .from(notifications)
    .where(and(mine, isNull(notifications.readAt)));
  return { items: rows.map(toNotification), unread: unread?.total ?? 0 };
}

/** Reading one twice keeps the first time it was read. Someone else's answers NOT_FOUND. */
export async function markNotificationRead(
  ctx: Ctx,
  actor: Actor,
  notificationId: string,
): Promise<Notification> {
  const mine = (id: string) =>
    and(eq(notifications.id, id), eq(notifications.recipientId, actor.id));
  if (!isUuid(notificationId)) throw notFound('This notification does not exist');
  await ctx.db
    .update(notifications)
    .set({ readAt: ctx.clock.now() })
    .where(and(mine(notificationId), isNull(notifications.readAt)));
  const [row] = await ctx.db.select().from(notifications).where(mine(notificationId)).limit(1);
  if (!row) throw notFound('This notification does not exist');
  return toNotification(row);
}

export async function markAllNotificationsRead(ctx: Ctx, actor: Actor): Promise<{ ok: true }> {
  await ctx.db
    .update(notifications)
    .set({ readAt: ctx.clock.now() })
    .where(and(eq(notifications.recipientId, actor.id), isNull(notifications.readAt)));
  return { ok: true };
}
