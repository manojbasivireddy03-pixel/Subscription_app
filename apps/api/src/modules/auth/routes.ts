import { routes, type Session } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import type { TokenPayload } from '../../core/auth';
import { registerRoute } from '../../core/route';
import type { UserRow } from '../../db/schema';
import { requestPasswordReset, resetPassword } from './password-link';
import { changePassword, loginWithPassword, requestOtp, toCurrentUser, verifyOtp } from './service';

export function registerAuthRoutes(app: FastifyInstance): void {
  const limited = { rateLimitPerMinute: app.ctx.config.authRateLimitMax };

  async function startSession(user: UserRow): Promise<Session> {
    const payload: TokenPayload = { sub: user.id, role: user.role };
    return { token: app.jwt.sign(payload), user: await toCurrentUser(app.ctx.db, user) };
  }

  registerRoute(
    app,
    routes.auth.requestOtp,
    ({ body }, ctx) => requestOtp(ctx, body.phone),
    limited,
  );

  registerRoute(
    app,
    routes.auth.verifyOtp,
    async ({ body }, ctx) => startSession(await verifyOtp(ctx, body.phone, body.code)),
    limited,
  );

  registerRoute(
    app,
    routes.auth.login,
    async ({ body }, ctx) => startSession(await loginWithPassword(ctx, body.email, body.password)),
    limited,
  );

  registerRoute(app, routes.auth.me, async ({ actor }, ctx) => toCurrentUser(ctx.db, actor));

  registerRoute(
    app,
    routes.auth.changePassword,
    ({ body, actor }, ctx) => changePassword(ctx, actor, body),
    limited,
  );

  registerRoute(
    app,
    routes.auth.forgotPassword,
    ({ body }, ctx) => requestPasswordReset(ctx, body.email),
    limited,
  );

  registerRoute(
    app,
    routes.auth.resetPassword,
    ({ body }, ctx) => resetPassword(ctx, body),
    limited,
  );
}
