import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { getSimulatedDevice, patchSimulatedDevice } from './service';

export function registerSimulatorRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.simulator.get, ({ params, actor }, ctx) =>
    getSimulatedDevice(ctx, actor, params.identifier),
  );

  registerRoute(app, routes.simulator.patch, ({ params, body, actor }, ctx) =>
    patchSimulatedDevice(ctx, actor, params.identifier, body),
  );
}
