import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import {
  assignDevice,
  claimDevice,
  listDevices,
  listMyInventory,
  markDefective,
  reportFound,
  reportLost,
} from './service';

export function registerInventoryRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.me.inventory, ({ query, actor }, ctx) =>
    listMyInventory(ctx, actor, query),
  );

  registerRoute(app, routes.me.claimDevice, ({ body, actor }, ctx) =>
    claimDevice(ctx, actor, body.identifier),
  );

  registerRoute(app, routes.me.reportLost, ({ params, actor }, ctx) =>
    reportLost(ctx, actor, params.id),
  );

  registerRoute(app, routes.me.reportFound, ({ params, actor }, ctx) =>
    reportFound(ctx, actor, params.id),
  );

  registerRoute(app, routes.devices.list, ({ query }, ctx) => listDevices(ctx, query));

  registerRoute(app, routes.devices.markDefective, ({ params }, ctx) =>
    markDefective(ctx, params.id),
  );

  registerRoute(app, routes.devices.assign, ({ params, body }, ctx) =>
    assignDevice(ctx, params.id, body.technicianId),
  );
}
