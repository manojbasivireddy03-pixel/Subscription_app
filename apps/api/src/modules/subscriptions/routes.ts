import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import {
  cancelSubscription,
  extendSubscription,
  listSubscriptions,
  makeSubscriptionLifetime,
} from './service';

export function registerSubscriptionRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.subscriptions.list, ({ query }, ctx) => listSubscriptions(ctx, query));
  registerRoute(app, routes.subscriptions.extend, ({ params, body }, ctx) =>
    extendSubscription(ctx, params.id, body),
  );
  registerRoute(app, routes.subscriptions.makeLifetime, ({ params }, ctx) =>
    makeSubscriptionLifetime(ctx, params.id),
  );
  registerRoute(app, routes.subscriptions.cancel, ({ params, body }, ctx) =>
    cancelSubscription(ctx, params.id, body),
  );
}
