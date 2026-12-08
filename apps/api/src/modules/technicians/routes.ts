import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import {
  createTechnician,
  getMyStats,
  listTechnicians,
  setAvailability,
  setTechnicianPassword,
  updateTechnician,
} from './service';

export function registerTechnicianRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.technicians.list, ({ query }, ctx) => listTechnicians(ctx, query));

  registerRoute(app, routes.technicians.update, ({ params, body }, ctx) =>
    updateTechnician(ctx, params.id, body),
  );

  registerRoute(app, routes.technicians.setPassword, ({ params, body }, ctx) =>
    setTechnicianPassword(ctx, params.id, body.password),
  );

  registerRoute(app, routes.technicians.create, ({ body }, ctx) => createTechnician(ctx, body));

  registerRoute(app, routes.me.stats, ({ actor }, ctx) => getMyStats(ctx, actor));

  registerRoute(app, routes.me.setAvailability, ({ body, actor }, ctx) =>
    setAvailability(ctx, actor, body.isOnline),
  );
}
