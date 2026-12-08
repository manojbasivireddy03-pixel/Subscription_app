import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import {
  createStaff,
  listRolePermissionSets,
  listStaff,
  updateRolePermissions,
  updateStaff,
} from './service';

export function registerStaffRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.staff.list, (_input, ctx) => listStaff(ctx));

  registerRoute(app, routes.staff.create, ({ body }, ctx) => createStaff(ctx, body));

  registerRoute(app, routes.staff.update, ({ params, body, actor }, ctx) =>
    updateStaff(ctx, params.id, body, actor.id),
  );

  registerRoute(app, routes.staff.permissions, (_input, ctx) => listRolePermissionSets(ctx));

  registerRoute(app, routes.staff.updatePermissions, ({ params, body }, ctx) =>
    updateRolePermissions(ctx, params.role, body.permissions),
  );
}
