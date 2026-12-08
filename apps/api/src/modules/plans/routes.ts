import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { createPlan, listPlans, updatePlan } from './service';

export function registerPlanRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.plans.list, ({ query }, ctx) => listPlans(ctx, query));

  registerRoute(app, routes.plans.create, ({ body }, ctx) => createPlan(ctx, body));

  registerRoute(app, routes.plans.update, ({ params, body }, ctx) =>
    updatePlan(ctx, params.id, body),
  );
}
