import { API_PREFIX, type RouteDef } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { ZodError } from 'zod';
import type { UserRow } from '../db/schema';
import { authenticate, authorise } from './auth';
import type { Ctx } from './context';
import { requirePermission } from './role-permissions';

declare module 'fastify' {
  interface FastifyInstance {
    ctx: Ctx;
  }
}

/** Output type of an optional schema: `undefined` when the route does not declare that part. */
type Parsed<T> = [NonNullable<T>] extends [never]
  ? undefined
  : NonNullable<T> extends z.ZodTypeAny
    ? z.output<NonNullable<T>>
    : never;

export interface RouteInput<R extends RouteDef> {
  params: Parsed<R['params']>;
  query: Parsed<R['query']>;
  body: Parsed<R['body']>;
  /** The signed-in user. Reading it in a handler for a `public` route throws. */
  readonly actor: UserRow;
}

export type RouteHandler<R extends RouteDef> = (
  input: RouteInput<R>,
  ctx: Ctx,
) => Promise<z.input<R['response']>>;

export interface RouteOptions {
  /** Requests per minute per client IP. Omit or 0 for no limit. */
  rateLimitPerMinute?: number;
}

/** The handler returned something the contract does not allow. Always a server bug. */
export class ContractDriftError extends Error {
  constructor(endpoint: string, cause: ZodError) {
    const issues = cause.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    super(`Response of ${endpoint} breaks the contract: ${issues.join('; ')}`);
    this.name = 'ContractDriftError';
  }
}

function parsePart(schema: z.ZodTypeAny | undefined, value: unknown): unknown {
  return schema ? schema.parse(value) : undefined;
}

/**
 * What an endpoint sends: `value` as its response schema reads it, so only fields the
 * contract names leave the server. `endpoint` ("GET /config") names it if that fails.
 */
export function serialise<S extends z.ZodTypeAny>(
  endpoint: string,
  schema: S,
  value: unknown,
): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ContractDriftError(endpoint, parsed.error);
  return parsed.data as z.output<S>;
}

/**
 * Register one route from the contract's route table: enforce its `auth`, validate params,
 * query and body with its schemas, and hand the typed result to `handler`.
 * The handler's return value always leaves through the route's response schema: fields the
 * contract does not name are dropped in every environment, and a result that breaks the
 * contract is a 500 rather than something a client has to make sense of.
 */
export function registerRoute<R extends RouteDef>(
  app: FastifyInstance,
  route: R,
  handler: RouteHandler<R>,
  options: RouteOptions = {},
): void {
  const ctx = app.ctx;
  const limit = options.rateLimitPerMinute ?? 0;
  const endpoint = `${route.method} ${route.path}`;

  app.route({
    method: route.method,
    url: `${API_PREFIX}${route.path}`,
    config: limit > 0 ? { rateLimit: { max: limit, timeWindow: '1 minute' } } : {},
    handler: async (request) => {
      const user = route.auth === 'public' ? null : await authenticate(ctx.db, request);
      if (user) {
        authorise(route.auth, user);
        if (route.permission) await requirePermission(ctx.db, user.role, route.permission);
      }

      const input = {
        params: parsePart(route.params, request.params),
        query: parsePart(route.query, request.query),
        body: parsePart(route.body, request.body),
        get actor(): UserRow {
          if (!user) throw new Error(`${route.method} ${route.path} is public and has no actor`);
          return user;
        },
      } as RouteInput<R>;

      return serialise(endpoint, route.response, await handler(input, ctx));
    },
  });
}
