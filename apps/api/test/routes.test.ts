import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allRoutes, API_PREFIX, ERROR_HTTP_STATUS, ErrorBody, routes } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootWarnings } from '../src/app';
import { parseConfig, parseTrustProxy } from '../src/config';
import { assertDemoDataAllowed } from '../src/db/script-support';
import { API_ROOT } from '../src/paths';
import { bearer, createTestApp, type TestApp } from './helpers/app';
import { createWorld, ticketBody, type World } from './helpers/world';

describe('route table', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  it('registers every route in the contract', () => {
    const missing = allRoutes()
      .filter(({ def }) => !t.app.hasRoute({ method: def.method, url: `${API_PREFIX}${def.path}` }))
      .map(({ name, def }) => `${name} (${def.method} ${def.path})`);
    expect(missing).toEqual([]);
    expect(allRoutes().length).toBeGreaterThan(30);
  });

  it('registers the three raw endpoints and the health check', () => {
    const raw = [
      { method: 'POST', url: `${API_PREFIX}/tickets/:id/photos` },
      { method: 'GET', url: `${API_PREFIX}/files/:photoId` },
      { method: 'GET', url: `${API_PREFIX}/events` },
      { method: 'GET', url: '/healthz' },
    ] as const;
    for (const route of raw)
      expect(t.app.hasRoute(route), `${route.method} ${route.url}`).toBe(true);
  });

  it('answers the health check and the public config', async () => {
    const health = await t.app.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ status: 'ok' });

    const config = await t.ok(routes.config.get, null);
    expect(config).toEqual({
      simulator: true,
      simulatorControls: 'all',
      otpDevMode: true,
      version: expect.any(String),
    });
  });

  it('sends the security headers on every kind of response', async () => {
    const responses = [
      await t.app.inject({ method: 'GET', url: `${API_PREFIX}/config` }),
      await t.app.inject({ method: 'GET', url: `${API_PREFIX}/nope` }),
      await t.app.inject({ method: 'GET', url: `${API_PREFIX}/tickets` }),
      await t.app.inject({ method: 'GET', url: '/healthz' }),
    ];
    expect(responses.map((response) => response.statusCode)).toEqual([200, 404, 401, 200]);
    for (const response of responses) {
      expect(response.headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
      });
      // Plain HTTP in development must stay usable.
      expect(response.headers['strict-transport-security']).toBeUndefined();
    }
  });

  it('protects every non-public route: no token is always 401', async () => {
    for (const { name, def } of allRoutes()) {
      if (def.auth === 'public') continue;
      const url = `${API_PREFIX}${def.path.replace(/:(\w+)/g, '1')}`;
      const response = await t.app.inject({ method: def.method, url });
      expect(response.statusCode, name).toBe(401);
      expect(ErrorBody.parse(response.json()).error.code, name).toBe('UNAUTHENTICATED');
    }
  });

  it('answers an unknown API path with a NOT_FOUND error body', async () => {
    const response = await t.app.inject({ method: 'GET', url: `${API_PREFIX}/nope` });
    expect(response.statusCode).toBe(404);
    expect(ErrorBody.parse(response.json()).error.code).toBe('NOT_FOUND');
  });

  it('reports schema failures as VALIDATION_ERROR with errors per field', async () => {
    const failure = await t.fail(routes.tickets.create, w.sales.token, {
      body: ticketBody({
        vehicleNumber: 'not a plate',
        foPhone: '123',
        appointmentTo: '2026-06-01',
      }),
    });
    expect(failure.status).toBe(ERROR_HTTP_STATUS.VALIDATION_ERROR);
    expect(failure.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(failure.details.fieldErrors as object).sort()).toEqual([
      'appointmentTo',
      'foPhone',
      'vehicleNumber',
    ]);
    expect(failure.message.length).toBeGreaterThan(5);
  });

  it('reports malformed JSON and bad path or query values as VALIDATION_ERROR', async () => {
    const malformed = await t.app.inject({
      method: 'POST',
      url: `${API_PREFIX}/auth/login`,
      headers: { 'content-type': 'application/json' },
      payload: '{"email":',
    });
    expect(malformed.statusCode).toBe(400);
    expect(ErrorBody.parse(malformed.json()).error.code).toBe('VALIDATION_ERROR');

    const badId = await t.app.inject({
      method: 'GET',
      url: `${API_PREFIX}/tickets/abc`,
      headers: bearer(w.sales.token),
    });
    expect(badId.statusCode).toBe(400);

    const badQuery = await t.fail(routes.tickets.list, w.sales.token, {
      query: { pageSize: 1000 },
    });
    expect(badQuery.details.fieldErrors).toHaveProperty('pageSize');
  });

  it('answers values the database cannot hold with a 4xx, never a 500', async () => {
    const hugeId = await t.fail(routes.tickets.get, w.sales.token, {
      params: { id: 99_999_999_999 },
    });
    expect(hugeId).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const hugeAssign = await t.fail(routes.tickets.assign, w.admin.token, {
      params: { id: 99_999_999_999 },
      body: { technicianId: w.techA.id },
    });
    expect(hugeAssign.code).toBe('NOT_FOUND');

    const farPage = await t.fail(routes.tickets.list, w.sales.token, {
      query: { page: 1e15, pageSize: 100 },
    });
    expect(farPage.code).toBe('VALIDATION_ERROR');

    const nulByte = await t.fail(routes.tickets.create, w.sales.token, {
      body: ticketBody({ foName: 'Null\u0000Byte Fleet' }),
    });
    expect(nulByte).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('accepts a POST with a JSON content type and no body', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: `${API_PREFIX}/tickets/999/rebroadcast`,
      headers: { ...bearer(w.sales.token), 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(404);
    expect(ErrorBody.parse(response.json()).error.code).toBe('NOT_FOUND');
  });

  it('answers CORS preflights for the configured origins only', async () => {
    const preflight = (origin: string) =>
      t.app.inject({
        method: 'OPTIONS',
        url: `${API_PREFIX}/tickets`,
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization,content-type',
        },
      });
    const allowed = await preflight('http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const other = await preflight('https://elsewhere.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('simulator routes without the simulator', () => {
  it('answer NOT_FOUND when another gateway is plugged in', async () => {
    const vendorGateway = {
      getHealth: async () => null,
      sendRelayCommand: async () => Promise.reject(new Error('not used')),
      pairFuelSensor: async () => Promise.reject(new Error('not used')),
      setFuelCalibration: async () => undefined,
    };
    const t = await createTestApp({ deps: { gateway: vendorGateway } });
    try {
      const w = await createWorld(t);
      const params = { identifier: '359990100000016' };
      expect(await t.fail(routes.simulator.get, w.admin.token, { params })).toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
      expect(
        (await t.fail(routes.simulator.patch, w.admin.token, { params, body: { ignition: true } }))
          .code,
      ).toBe('NOT_FOUND');
      expect(await t.ok(routes.config.get, null)).toMatchObject({
        simulator: false,
        simulatorControls: 'off',
      });
    } finally {
      await t.close();
    }
  });
});

describe('production mode', () => {
  it('adds Strict-Transport-Security and still strips responses down to the contract', async () => {
    const t = await createTestApp({
      env: {
        NODE_ENV: 'production',
        JWT_SECRET: 'a-production-jwt-secret-of-32-chars!',
        FILE_SIGNING_SECRET: 'a-production-file-secret-of-32-chars',
        DATABASE_URL: 'postgres://app@db.internal/fsm',
        SERVE_STATIC: 'false',
        LOG_LEVEL: 'silent',
      },
    });
    try {
      const response = await t.app.inject({ method: 'GET', url: `${API_PREFIX}/config` });
      expect(response.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains',
      );
      expect(response.headers['x-frame-options']).toBe('DENY');
      // Production defaults: no dev OTP, and the simulator switched off for everyone.
      expect(response.json()).toEqual({
        simulator: true,
        simulatorControls: 'off',
        otpDevMode: false,
        version: expect.any(String),
      });
    } finally {
      await t.close();
    }
  });
});

describe('static serving', () => {
  it('does not crash when the built frontends are missing', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'fsm-static-none-'));
    const t = await createTestApp({
      env: { SERVE_STATIC: 'true' },
      deps: { staticRoots: { technician: path.join(empty, 'a'), console: path.join(empty, 'b') } },
    });
    try {
      expect((await t.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
      expect((await t.app.inject({ method: 'GET', url: '/' })).statusCode).toBe(404);
      expect((await t.ok(routes.config.get, null)).simulator).toBe(true);
    } finally {
      await t.close();
      await rm(empty, { recursive: true, force: true });
    }
  });

  describe('with both frontends built', () => {
    let root: string;
    let t: TestApp;

    beforeAll(async () => {
      root = await mkdtemp(path.join(tmpdir(), 'fsm-static-'));
      for (const name of ['technician', 'console']) {
        await mkdir(path.join(root, name, 'assets'), { recursive: true });
        await writeFile(
          path.join(root, name, 'index.html'),
          `<html><body>${name} app</body></html>`,
        );
        await writeFile(path.join(root, name, 'assets', 'app.js'), `console.log('${name}')`);
        await writeFile(path.join(root, name, 'assets', 'app.js.map'), '{"sources":["App.tsx"]}');
      }
      t = await createTestApp({
        env: { SERVE_STATIC: 'true' },
        deps: {
          staticRoots: {
            technician: path.join(root, 'technician'),
            console: path.join(root, 'console'),
          },
        },
      });
    });
    afterAll(async () => {
      await t.close();
      await rm(root, { recursive: true, force: true });
    });

    const get = (url: string) => t.app.inject({ method: 'GET', url });

    it('serves the technician app at / with an SPA fallback', async () => {
      expect((await get('/')).body).toContain('technician app');
      const deepLink = await get('/tickets/1000001');
      expect(deepLink.statusCode).toBe(200);
      expect(deepLink.headers['content-type']).toContain('text/html');
      expect(deepLink.body).toContain('technician app');
      expect((await get('/assets/app.js')).headers['cache-control']).toContain('immutable');
    });

    it('serves the console at /console/ with its own SPA fallback', async () => {
      expect((await get('/console/')).body).toContain('console app');
      expect((await get('/console/review/1000001')).body).toContain('console app');
      expect((await get('/console/assets/app.js')).body).toContain('console');
      const bare = await get('/console');
      expect(bare.statusCode).toBe(302);
      expect(bare.headers.location).toBe('/console/');
    });

    it('never shadows the API or invents files', async () => {
      const api = await get(`${API_PREFIX}/nope`);
      expect(api.statusCode).toBe(404);
      expect(ErrorBody.parse(api.json()).error.code).toBe('NOT_FOUND');
      expect((await get(`${API_PREFIX}/config`)).json()).toHaveProperty('simulator');
      expect((await get('/healthz')).json()).toMatchObject({ status: 'ok' });
      expect((await get('/assets/missing.js')).statusCode).toBe(404);
    });

    it('does not hand out source maps, even when a build left them next to the code', async () => {
      for (const url of ['/assets/app.js.map', '/console/assets/app.js.map']) {
        const response = await get(url);
        expect(response.statusCode, url).toBe(404);
        expect(response.body).not.toContain('App.tsx');
      }
      const page = await get('/');
      expect(page.headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
      });
      expect((await get('/assets/app.js')).headers['x-content-type-options']).toBe('nosniff');
    });
  });
});

describe('configuration', () => {
  it('uses the documented defaults outside production', () => {
    const config = parseConfig({});
    expect(config).toMatchObject({
      env: 'development',
      port: 4000,
      host: '0.0.0.0',
      databaseUrl: undefined,
      otpDevMode: true,
      deviceGateway: 'simulator',
      offerTtlMinutes: 30,
      serveStatic: false,
      seedOnEmpty: true,
    });
    // Unset, the embedded database and the uploads live under apps/api/.data.
    expect(config.pgliteDir).toBe(path.join(API_ROOT, '.data', 'pg'));
    expect(config.storageDir).toBe(path.join(API_ROOT, '.data', 'uploads'));
    // A throwaway database gets a throwaway upload folder, unless one is named.
    const throwaway = parseConfig({ PGLITE_DIR: 'memory://' });
    expect(throwaway.pgliteDir).toBe('memory://');
    expect(throwaway.storageDir.startsWith(tmpdir())).toBe(true);
    expect(parseConfig({ PGLITE_DIR: 'memory://', STORAGE_DIR: '/srv/photos' }).storageDir).toBe(
      '/srv/photos',
    );
    expect(config.corsOrigins).toContain('http://localhost:5173');
    expect(config.corsOrigins).toContain('http://localhost:5174');
  });

  const PRODUCTION = {
    NODE_ENV: 'production',
    JWT_SECRET: 'a-production-jwt-secret-of-32-chars!',
    FILE_SIGNING_SECRET: 'a-production-file-secret-of-32-chars',
    DATABASE_URL: 'postgres://app@db.internal/fsm',
  };

  it('flips the production defaults', () => {
    expect(parseConfig(PRODUCTION)).toMatchObject({
      isProduction: true,
      otpDevMode: false,
      serveStatic: true,
      seedOnEmpty: false,
      simulatorControls: 'off',
      allowInsecureDemo: false,
    });
    expect(parseConfig({})).toMatchObject({ simulatorControls: 'all', allowInsecureDemo: false });
    expect(parseConfig({ ...PRODUCTION, SIMULATOR_CONTROLS: 'staff' }).simulatorControls).toBe(
      'staff',
    );
    expect(() => parseConfig({ SIMULATOR_CONTROLS: 'everyone' })).toThrow(/SIMULATOR_CONTROLS/);
  });

  it('refuses to boot in production on a missing, public or short secret', () => {
    for (const name of ['JWT_SECRET', 'FILE_SIGNING_SECRET'] as const) {
      const devValue =
        name === 'JWT_SECRET' ? parseConfig({}).jwtSecret : parseConfig({}).fileSigningSecret;
      const boot = (value: string | undefined) => () =>
        parseConfig({ ...PRODUCTION, [name]: value });
      expect(boot(undefined)).toThrow(new RegExp(`${name} must be set when NODE_ENV=production`));
      expect(boot('')).toThrow(new RegExp(`${name} must be set`));
      expect(boot(devValue)).toThrow(new RegExp(`${name} is the development value.*public`));
      expect(boot('only-31-characters-long-secret!')).toThrow(
        new RegExp(`${name} must be at least 32 characters`),
      );
      expect(boot('x'.repeat(15))).toThrow(new RegExp(name));
      // The escape hatch for demos never covers the secrets.
      expect(() =>
        parseConfig({ ...PRODUCTION, ALLOW_INSECURE_DEMO: 'true', [name]: devValue }),
      ).toThrow(new RegExp(`${name} is the development value`));
    }
    // Outside production the development values are what makes "npm run dev" just work.
    expect(parseConfig({}).jwtSecret).toBe('dev-only-jwt-secret-change-me');
  });

  it('refuses the development switches in production, naming the variable', () => {
    const { DATABASE_URL: _unset, ...withoutDatabase } = PRODUCTION;
    expect(() => parseConfig(withoutDatabase)).toThrow(/DATABASE_URL must be set/);
    expect(() => parseConfig({ ...PRODUCTION, OTP_DEV_MODE: 'true' })).toThrow(
      /OTP_DEV_MODE=true is refused when NODE_ENV=production/,
    );
    expect(() => parseConfig({ ...PRODUCTION, SEED_ON_EMPTY: 'true' })).toThrow(
      /SEED_ON_EMPTY=true is refused when NODE_ENV=production/,
    );
    // Said plainly off, they are fine.
    expect(
      parseConfig({ ...PRODUCTION, OTP_DEV_MODE: 'false', SEED_ON_EMPTY: 'false' }),
    ).toMatchObject({
      otpDevMode: false,
      seedOnEmpty: false,
    });
  });

  it('allows the demo shortcuts in production only behind ALLOW_INSECURE_DEMO, loudly', () => {
    const { DATABASE_URL: _unset, ...withoutDatabase } = PRODUCTION;
    const demo = parseConfig({
      ...withoutDatabase,
      ALLOW_INSECURE_DEMO: 'true',
      OTP_DEV_MODE: 'true',
      SEED_ON_EMPTY: 'true',
      PGLITE_DIR: 'memory://',
    });
    expect(demo).toMatchObject({
      isProduction: true,
      allowInsecureDemo: true,
      databaseUrl: undefined,
      otpDevMode: true,
      seedOnEmpty: true,
      // Still production defaults wherever the demo did not ask otherwise.
      simulatorControls: 'off',
    });
    const sender = { send: async () => undefined };
    expect(bootWarnings({ config: demo, otpSender: sender })).toEqual([
      expect.stringMatching(/ALLOW_INSECURE_DEMO=true.*NEVER use this with real/),
    ]);
    expect(bootWarnings({ config: parseConfig(PRODUCTION), otpSender: sender })).toEqual([]);
    // The flag means nothing outside production.
    expect(parseConfig({ ALLOW_INSECURE_DEMO: 'true' }).allowInsecureDemo).toBe(false);

    // Loading demo data from the command line follows the same rule.
    expect(() => assertDemoDataAllowed(parseConfig(PRODUCTION), 'load the demo data')).toThrow(
      /Refusing to load the demo data when NODE_ENV=production/,
    );
    expect(() => assertDemoDataAllowed(demo, 'load the demo data')).not.toThrow();
    expect(() => assertDemoDataAllowed(parseConfig({}), 'load the demo data')).not.toThrow();
  });

  it('takes the first admin from the environment only as a complete, strong pair', () => {
    expect(parseConfig({}).bootstrapAdmin).toBeNull();
    expect(
      parseConfig({
        BOOTSTRAP_ADMIN_EMAIL: ' Owner@Example.com ',
        BOOTSTRAP_ADMIN_PASSWORD: 'twelve chars',
      }).bootstrapAdmin,
    ).toEqual({ email: 'owner@example.com', password: 'twelve chars' });
    expect(() => parseConfig({ BOOTSTRAP_ADMIN_EMAIL: 'owner@example.com' })).toThrow(
      /BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must be set together/,
    );
    expect(() => parseConfig({ BOOTSTRAP_ADMIN_PASSWORD: 'twelve chars' })).toThrow(/set together/);
    expect(() =>
      parseConfig({
        BOOTSTRAP_ADMIN_EMAIL: 'owner@example.com',
        BOOTSTRAP_ADMIN_PASSWORD: 'eleven char',
      }),
    ).toThrow(/BOOTSTRAP_ADMIN_PASSWORD must be 12 to 72 characters/);
    expect(() =>
      parseConfig({
        BOOTSTRAP_ADMIN_EMAIL: 'not-an-email',
        BOOTSTRAP_ADMIN_PASSWORD: 'twelve chars',
      }),
    ).toThrow(/BOOTSTRAP_ADMIN_EMAIL/);
  });

  it('trusts proxies by count or by address, and never all of them', () => {
    expect(parseConfig({}).trustProxy).toBe(false);
    for (const off of ['false', '0', '']) expect(parseTrustProxy(off || undefined)).toBe(false);
    expect(parseConfig({ TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(parseConfig({ TRUST_PROXY: ' 10.0.0.0/8, 127.0.0.1 ,fd00::/8' }).trustProxy).toEqual([
      '10.0.0.0/8',
      '127.0.0.1',
      'fd00::/8',
    ]);
    expect(() => parseConfig({ TRUST_PROXY: 'true' })).toThrow(
      /TRUST_PROXY=true is refused.*X-Forwarded-For.*rate limit.*number of proxies.*addresses/s,
    );
    for (const bad of ['yes', '10.0.0.0/33', 'proxy.internal', '10.0.0.1/8/8', '-1', ',']) {
      expect(() => parseConfig({ TRUST_PROXY: bad }), bad).toThrow(/TRUST_PROXY must be false/);
    }
  });

  it('rejects values it does not understand', () => {
    expect(() => parseConfig({ DEVICE_GATEWAY: 'vendor-x' })).toThrow(/DEVICE_GATEWAY/);
    expect(() => parseConfig({ PORT: 'eighty' })).toThrow(/PORT/);
  });
});
