import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from './service';

export function registerNotificationRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.notifications.list, ({ query, actor }, ctx) =>
    listNotifications(ctx, actor, query),
  );

  registerRoute(app, routes.notifications.markRead, ({ params, actor }, ctx) =>
    markNotificationRead(ctx, actor, params.id),
  );

  registerRoute(app, routes.notifications.markAllRead, ({ actor }, ctx) =>
    markAllNotificationsRead(ctx, actor),
  );
}
