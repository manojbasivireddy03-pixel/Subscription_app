import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  API_PREFIX,
  buildPath,
  buildQuery,
  type ErrorCode,
  type RouteDef,
  type RouteInput,
  type RouteOutput,
} from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { type AppDeps, buildApp } from '../../src/app';
import { type AppConfig, parseConfig } from '../../src/config';
import { type Clock, ManualClock } from '../../src/core/clock';
import type { Ctx } from '../../src/core/context';
import type { DatabaseHandle, Db } from '../../src/db/client';
import { wipeDatabase } from '../../src/db/demo';
import { migrateDatabase } from '../../src/db/migrate';
import type { DeviceGateway } from '../../src/gateway/types';
import { openTestDatabase } from './database';

/** A fixed "now" so nothing in the suite depends on the day it runs. A Wednesday, 12:00 IST. */
export const TEST_NOW = new Date('2026-06-17T06:30:00.000Z');

export interface ApiFailure {
  status: number;
  code: ErrorCode;
  message: string;
  details: Record<string, unknown>;
}

export interface TestApp {
  app: FastifyInstance;
  ctx: Ctx;
  clock: ManualClock;
  config: AppConfig;
  /** Call a contract route and expect success. Returns the parsed body. */
  ok<R extends RouteDef>(
    route: R,
    token: string | null,
    input?: RouteInput<R>,
  ): Promise<RouteOutput<R>>;
  /** Call a contract route and expect an error. Returns status and the error body. */
  fail<R extends RouteDef>(
    route: R,
    token: string | null,
    input?: RouteInput<R>,
  ): Promise<ApiFailure>;
  /** Raw call, for when both outcomes are possible. */
  send<R extends RouteDef>(
    route: R,
    token: string | null,
    input?: RouteInput<R>,
  ): Promise<{ status: number; body: unknown }>;
  /** Empty every table, keeping the schema. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

type LooseInput = {
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
};

export function bearer(token: string | null): Record<string, string> {
  return token ? { authorization: `Bearer ${token}` } : {};
}

function asFailure(status: number, body: unknown): ApiFailure {
  const error = (body as { error?: Partial<ApiFailure> }).error;
  expect(error, `expected an error body, got ${JSON.stringify(body)}`).toBeDefined();
  return {
    status,
    code: error?.code as ErrorCode,
    message: String(error?.message),
    details: (error?.details ?? {}) as Record<string, unknown>,
  };
}

export interface TestAppOptions {
  env?: Record<string, string>;
  deps?: Partial<Omit<AppDeps, 'db' | 'config'>>;
  /** Reuse an already opened database instead of creating one. */
  database?: DatabaseHandle;
  /** Build the device gateway from the app's own database and clock. */
  makeGateway?: (db: Db, clock: Clock) => DeviceGateway;
}

/** A full app on a throwaway database, a temporary upload folder and a manual clock. */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const database = options.database ?? (await openTestDatabase());
  await migrateDatabase(database);
  const storageDir = await mkdtemp(path.join(tmpdir(), 'fsm-api-test-'));
  const config = parseConfig({ NODE_ENV: 'test', STORAGE_DIR: storageDir, ...options.env });
  const clock = new ManualClock(TEST_NOW);
  const app = await buildApp({
    db: database.db,
    config,
    clock,
    offerSweepMs: 0,
    ...(options.makeGateway ? { gateway: options.makeGateway(database.db, clock) } : {}),
    ...options.deps,
  });
  await app.ready();

  async function send<R extends RouteDef>(route: R, token: string | null, input?: RouteInput<R>) {
    const { params, query, body } = (input ?? {}) as LooseInput;
    const hasBody = route.body !== undefined && route.method !== 'GET';
    const response = await app.inject({
      method: route.method,
      url: `${API_PREFIX}${buildPath(route.path, params)}${buildQuery(query)}`,
      headers: bearer(token),
      ...(hasBody ? { payload: (body ?? {}) as object } : {}),
    });
    return { status: response.statusCode, body: response.json() as unknown };
  }

  return {
    app,
    ctx: app.ctx,
    clock,
    config,
    send,
    async ok(route, token, input) {
      const { status, body } = await send(route, token, input);
      expect(status, `${route.method} ${route.path} -> ${JSON.stringify(body)}`).toBe(200);
      return body as RouteOutput<typeof route>;
    },
    async fail(route, token, input) {
      const { status, body } = await send(route, token, input);
      expect(status, `${route.method} ${route.path} unexpectedly succeeded`).toBeGreaterThan(399);
      return asFailure(status, body);
    },
    reset: () => wipeDatabase(database.db),
    async close() {
      await app.close();
      if (!options.database) await database.close();
      await rm(storageDir, { recursive: true, force: true });
    },
  };
}
