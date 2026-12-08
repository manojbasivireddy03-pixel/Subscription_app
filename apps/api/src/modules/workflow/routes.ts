import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { getDeviceHealth, pairFuelSensor, sendRelayCommand } from './commands';
import { completeStep, submitTicket } from './engine';

export function registerWorkflowRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.tickets.completeStep, ({ params, body, actor }, ctx) =>
    completeStep(ctx, actor, params.id, { workflow: params.workflow, step: params.step }, body),
  );

  registerRoute(app, routes.tickets.submit, ({ params, actor }, ctx) =>
    submitTicket(ctx, actor, params.id),
  );

  registerRoute(app, routes.tickets.deviceHealth, ({ params, actor }, ctx) =>
    getDeviceHealth(ctx, actor, params.id),
  );

  registerRoute(app, routes.tickets.relayCommand, ({ params, body, actor }, ctx) =>
    sendRelayCommand(ctx, actor, params.id, body.command),
  );

  registerRoute(app, routes.tickets.pairFuelSensor, ({ params, actor }, ctx) =>
    pairFuelSensor(ctx, actor, params.id),
  );
}
