import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import {
  acceptOffer,
  assignTicket,
  bulkAssignTickets,
  declineOffer,
  listMyOffers,
  listTicketOffers,
  rebroadcastTicket,
} from './service';

export function registerDispatchRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.me.offers, ({ actor }, ctx) => listMyOffers(ctx, actor));

  registerRoute(app, routes.offers.accept, ({ params, actor }, ctx) =>
    acceptOffer(ctx, actor, params.id),
  );

  registerRoute(app, routes.offers.decline, ({ params, body, actor }, ctx) =>
    declineOffer(ctx, actor, params.id, body.reason),
  );

  registerRoute(app, routes.tickets.offers, ({ params }, ctx) => listTicketOffers(ctx, params.id));

  registerRoute(app, routes.tickets.rebroadcast, ({ params, actor }, ctx) =>
    rebroadcastTicket(ctx, actor, params.id),
  );

  registerRoute(app, routes.tickets.assign, ({ params, body, actor }, ctx) =>
    assignTicket(ctx, actor, params.id, body.technicianId),
  );

  registerRoute(app, routes.tickets.bulkAssign, ({ body, actor }, ctx) =>
    bulkAssignTickets(ctx, actor, body.ticketIds, body.technicianId),
  );
}
