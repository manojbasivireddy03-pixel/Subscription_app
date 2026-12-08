import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { getDashboardSummary } from './service';

export function registerDashboardRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.dashboard.summary, (_input, ctx) => getDashboardSummary(ctx));
}
