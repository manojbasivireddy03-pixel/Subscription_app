import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { cancelTicket, createTicket, getTicket, listMyTickets, listTickets } from './service';

export function registerTicketRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.tickets.list, ({ query, actor }, ctx) =>
    listTickets(ctx, actor, query),
  );

  registerRoute(app, routes.tickets.create, ({ body, actor }, ctx) =>
    createTicket(ctx, actor, body),
  );

  registerRoute(app, routes.tickets.get, ({ params, actor }, ctx) =>
    getTicket(ctx, actor, params.id),
  );

  registerRoute(app, routes.tickets.cancel, ({ params, body, actor }, ctx) =>
    cancelTicket(ctx, actor, params.id, body),
  );

  registerRoute(app, routes.me.tickets, ({ query, actor }, ctx) =>
    listMyTickets(ctx, actor, query),
  );
}
