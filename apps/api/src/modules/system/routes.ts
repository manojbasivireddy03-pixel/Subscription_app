import { routes } from '@fsm/contract';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';

export function registerSystemRoutes(app: FastifyInstance): void {
  /** Liveness and database reachability, for load balancers and the deploy script. */
  app.get('/healthz', async () => {
    await app.ctx.db.execute(sql`select 1`);
    return { status: 'ok', version: app.ctx.config.version };
  });

  registerRoute(app, routes.config.get, async (_input, ctx) => ({
    simulator: ctx.simulator !== null,
    simulatorControls: ctx.simulator ? ctx.config.simulatorControls : 'off',
    otpDevMode: ctx.config.otpDevMode,
    version: ctx.config.version,
  }));
}
