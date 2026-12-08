import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { reviewTicket } from './service';

export function registerReviewRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.tickets.review, ({ params, body, actor }, ctx) =>
    reviewTicket(ctx, actor, params.id, body),
  );
}
