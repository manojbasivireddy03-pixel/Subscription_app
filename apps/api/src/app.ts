import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { RULES } from '@fsm/contract';
import Fastify, { type FastifyInstance, type FastifyServerOptions, LogController } from 'fastify';
import type { AppConfig, TrustProxy } from './config';
import { type EventBus, InProcessEventBus } from './core/bus';
import { type Clock, systemClock } from './core/clock';
import type { Ctx, Log, Mailer, OtpSender } from './core/context';
import { SmtpMailer, UnconfiguredMailer } from './mail/mailer';
import { loggable, registerErrorHandler, routeNotFound, sendError } from './core/error-handler';
import { AppError } from './core/errors';
import type { Db } from './db/client';
import { SimulatorGateway } from './gateway/simulator';
import type { DeviceGateway } from './gateway/types';
import { MemoryOtpLedger } from './modules/auth/otp-ledger';
import { UnconfiguredOtpSender } from './modules/auth/otp-sender';
import { registerAuthRoutes } from './modules/auth/routes';
import { registerCustomerUserRoutes } from './modules/customer-users/routes';
import { registerDashboardRoutes } from './modules/dashboard/routes';
import { registerDispatchRoutes } from './modules/dispatch/routes';
import { sweepExpiredOffers } from './modules/dispatch/service';
import { registerInventoryRoutes } from './modules/inventory/routes';
import { registerNotificationRoutes } from './modules/notifications/routes';
import { registerStockRoutes } from './modules/stock/routes';
import { registerPhotoRoutes } from './modules/photos/routes';
import { registerPlanRoutes } from './modules/plans/routes';
import { DEFAULT_HEARTBEAT_MS, registerRealtimeRoutes } from './modules/realtime/routes';
import { registerReviewRoutes } from './modules/review/routes';
import { registerSalesRoutes } from './modules/sales/routes';
import { registerSimulatorRoutes } from './modules/simulator/routes';
import { registerStaffRoutes } from './modules/staff/routes';
import { registerSubscriptionRoutes } from './modules/subscriptions/routes';
import { registerSystemRoutes } from './modules/system/routes';
import { registerTechnicianRoutes } from './modules/technicians/routes';
import { registerTicketRoutes } from './modules/tickets/routes';
import { registerWorkflowRoutes } from './modules/workflow/routes';
import { registerStaticApps, type StaticApps, type StaticRoots } from './static';
import { LocalDiskStorage } from './storage/local-disk';
import { UrlSigner } from './storage/signing';
import type { FileStorage } from './storage/types';

const DEFAULT_OFFER_SWEEP_MS = 60_000;

/** Everything the app is built from. Only `db` and `config` are required; tests swap the rest. */
export interface AppDeps {
  db: Db;
  config: AppConfig;
  clock?: Clock;
  bus?: EventBus;
  /** Defaults to the simulator. Any other gateway turns the simulator routes off. */
  gateway?: DeviceGateway;
  storage?: FileStorage;
  otpSender?: OtpSender;
  /** Defaults to SMTP when configured, otherwise a stand-in that logs in development. */
  mailer?: Mailer;
  /** Interval of the SSE `ping`. Default 25 s. */
  heartbeatMs?: number;
  /** Interval of the offer-expiry sweep. Default 60 s; 0 turns the background sweep off. */
  offerSweepMs?: number;
  /** Folders of the built frontends, used when `config.serveStatic` is on. */
  staticRoots?: StaticRoots;
}

function loggerOptions(config: AppConfig): FastifyServerOptions['logger'] {
  if (config.logLevel === 'silent') return false;
  if (config.isProduction) return { level: config.logLevel };
  return {
    level: config.logLevel,
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname,reqId', singleLine: true },
    },
  };
}

function logFor(app: FastifyInstance): Log {
  return {
    info: (message) => app.log.info(message),
    warn: (message) => app.log.warn(message),
    error: (message) => app.log.error(message),
  };
}

function buildContext(app: FastifyInstance, deps: AppDeps): Ctx {
  const clock = deps.clock ?? systemClock;
  const gateway = deps.gateway ?? new SimulatorGateway(deps.db, clock);
  const log = logFor(app);
  return {
    db: deps.db,
    config: deps.config,
    clock,
    bus: deps.bus ?? new InProcessEventBus(),
    gateway,
    simulator: gateway instanceof SimulatorGateway ? gateway : null,
    storage: deps.storage ?? new LocalDiskStorage(deps.config.storageDir),
    signer: new UrlSigner(deps.config.fileSigningSecret, clock),
    otpSender: deps.otpSender ?? new UnconfiguredOtpSender(log),
    mailer:
      deps.mailer ??
      (deps.config.smtp
        ? new SmtpMailer(deps.config.smtp, log)
        : new UnconfiguredMailer(log, deps.config.isProduction)),
    unregisteredOtp: new MemoryOtpLedger(),
    log,
  };
}

/**
 * Things the operator should know at boot: the server starts, but not in a state anyone
 * should mistake for a normal production deployment.
 */
export function bootWarnings(ctx: Pick<Ctx, 'config' | 'otpSender'>): string[] {
  const warnings: string[] = [];
  if (ctx.config.allowInsecureDemo) {
    warnings.push(
      'ALLOW_INSECURE_DEMO=true: running in production mode with the demo shortcuts allowed ' +
        '(embedded database, login codes shown on screen, demo accounts with a public password). ' +
        'NEVER use this with real customers, vehicles or devices.',
    );
  }
  if (!ctx.config.otpDevMode && ctx.otpSender instanceof UnconfiguredOtpSender) {
    warnings.push(
      'OTP_DEV_MODE is off and no SMS sender is plugged in: technicians cannot sign in. ' +
        'Every request for a login code will fail until an OtpSender is configured.',
    );
  }
  return warnings;
}

/** Headers every response carries, whatever produced it: a route, a file or an error. */
function setSecurityHeaders(app: FastifyInstance, config: AppConfig): void {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    if (config.isProduction) {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });
}

/**
 * `TRUST_PROXY` in Fastify's terms. A list of proxy addresses goes through as it is. A hop
 * count is spelled out as a function, because Fastify itself treats a bare number as "trust
 * nobody": the nearest `count` hops are believed and the address the last of them reports is
 * the client. That holds only while the API cannot be reached except through those proxies.
 */
function trustProxyOption(trustProxy: TrustProxy): FastifyServerOptions['trustProxy'] {
  if (typeof trustProxy !== 'number') return trustProxy;
  return (_address, hop) => hop < trustProxy;
}

/** One line per request instead of Fastify's two multi-line entries. Health checks stay quiet. */
function logRequests(app: FastifyInstance): void {
  app.addHook('onResponse', async (request, reply) => {
    if (request.url === '/healthz') return;
    const path = request.url.split('?')[0];
    const ms = Math.round(reply.elapsedTime);
    request.log.info(`${request.method} ${path} ${reply.statusCode} ${ms}ms`);
  });
}

/** Clients send no body on some POSTs; accept that even when they label it as JSON. */
function acceptEmptyJsonBodies(app: FastifyInstance): void {
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (typeof body === 'string' && body.trim() === '') done(null, undefined);
    else parseJson(request, body as string, done);
  });
}

async function registerPlugins(app: FastifyInstance, config: AppConfig): Promise<void> {
  await app.register(cors, {
    origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Accept'],
    maxAge: 86_400,
  });
  // One algorithm, named on both sides: a token signed any other way is not ours.
  await app.register(jwt, {
    secret: config.jwtSecret,
    sign: { algorithm: 'HS256', expiresIn: '7d' },
    verify: { algorithms: ['HS256'] },
  });
  await app.register(multipart, {
    limits: { fileSize: RULES.maxPhotoBytes, files: 1, fields: 10 },
  });
  // Opt-in per route: only the auth routes ask for a limit.
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, limit) =>
      new AppError('RATE_LIMITED', `Too many attempts. Try again in ${limit.after}.`),
  });
}

function registerRoutes(app: FastifyInstance, heartbeatMs: number): void {
  registerSystemRoutes(app);
  registerAuthRoutes(app);
  registerTicketRoutes(app);
  registerDispatchRoutes(app);
  registerNotificationRoutes(app);
  registerWorkflowRoutes(app);
  registerPhotoRoutes(app);
  registerReviewRoutes(app);
  registerInventoryRoutes(app);
  registerStockRoutes(app);
  registerTechnicianRoutes(app);
  registerStaffRoutes(app);
  registerPlanRoutes(app);
  registerSalesRoutes(app);
  registerSubscriptionRoutes(app);
  registerCustomerUserRoutes(app);
  registerDashboardRoutes(app);
  registerSimulatorRoutes(app);
  registerRealtimeRoutes(app, heartbeatMs);
}

function registerNotFound(app: FastifyInstance, staticApps: StaticApps | null): void {
  app.setNotFoundHandler(async (request, reply) => {
    const urlPath = request.url.split('?')[0] ?? request.url;
    const isPageLoad = request.method === 'GET';
    if (staticApps && isPageLoad && (await staticApps.fallback(urlPath, reply))) return reply;
    return sendError(reply, routeNotFound(request));
  });
}

/** Expire stale offers in the background for as long as the app is up. */
function startOfferSweep(app: FastifyInstance, intervalMs: number): void {
  if (intervalMs <= 0) return;
  const sweep = () => {
    sweepExpiredOffers(app.ctx).catch((error: unknown) => {
      app.log.error(loggable(error), 'offer expiry sweep failed');
    });
  };
  const timer = setInterval(sweep, intervalMs);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
}

/**
 * Build the Fastify instance. Used by the server entry and, with an in-memory database and
 * a manual clock, by the tests. The caller owns the database and closes it.
 */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    logger: loggerOptions(config),
    trustProxy: trustProxyOption(config.trustProxy),
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.decorate('ctx', buildContext(app, deps));
  logRequests(app);
  setSecurityHeaders(app, config);

  registerErrorHandler(app);
  acceptEmptyJsonBodies(app);
  await registerPlugins(app, config);
  registerRoutes(app, deps.heartbeatMs ?? DEFAULT_HEARTBEAT_MS);
  registerNotFound(
    app,
    config.serveStatic ? await registerStaticApps(app, deps.staticRoots) : null,
  );
  startOfferSweep(app, deps.offerSweepMs ?? DEFAULT_OFFER_SWEEP_MS);
  for (const warning of bootWarnings(app.ctx)) app.log.warn(warning);

  return app;
}
