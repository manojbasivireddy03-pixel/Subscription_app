import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { createCustomerUser, getSeats, listCustomerUsers, updateCustomerUser } from './service';

export function registerCustomerUserRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.customerUsers.list, ({ query }, ctx) => listCustomerUsers(ctx, query));

  registerRoute(app, routes.customerUsers.create, ({ body, actor }, ctx) =>
    createCustomerUser(ctx, actor, body),
  );

  registerRoute(app, routes.customerUsers.update, ({ params, body }, ctx) =>
    updateCustomerUser(ctx, params.id, body),
  );

  registerRoute(app, routes.customerUsers.seats, ({ params }, ctx) => getSeats(ctx, params.id));
}
