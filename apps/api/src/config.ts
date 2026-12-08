import { hkdfSync } from 'node:crypto';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SimulatorControls } from '@fsm/contract';
import dotenv from 'dotenv';
import { z } from 'zod';
import { API_ROOT } from './paths';

const DEV_JWT_SECRET = 'dev-only-jwt-secret-change-me';
const DEV_FILE_SIGNING_SECRET = 'dev-only-file-signing-secret-change-me';
/** Shortest secret accepted in production: 32 characters, as much as an HS256 key can use. */
const MIN_PRODUCTION_SECRET_LENGTH = 32;
const MIN_BOOTSTRAP_PASSWORD_LENGTH = 12;
/** bcrypt reads no further than this. */
const MAX_PASSWORD_LENGTH = 72;
/**
 * Unset, the database and the uploads live in `apps/api/.data` wherever the process was
 * started from. A path given in the environment is used as given (relative to the cwd).
 */
const DEFAULT_DATA_DIR = path.join(API_ROOT, '.data');
const IN_MEMORY = 'memory://';

/**
 * Photos belong to the database that references them, so a throwaway in-memory database
 * gets a throwaway upload folder instead of leaving orphaned files in the repository.
 */
function defaultStorageDir(databaseUrl: string | undefined, pgliteDir: string): string {
  const throwaway = !databaseUrl && pgliteDir.startsWith(IN_MEMORY);
  return throwaway
    ? path.join(tmpdir(), `fsm-uploads-${process.pid}`)
    : path.join(DEFAULT_DATA_DIR, 'uploads');
}
const DEV_CORS_ORIGINS =
  'http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174';

/** "true"/"false" style switch. Unset or empty means "use the default". */
const Flag = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v === 'true' || v === '1'));

const blankAsUnset = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65_535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.preprocess(blankAsUnset, z.string().optional()),
  PGLITE_DIR: z.preprocess(blankAsUnset, z.string().optional()),
  JWT_SECRET: z.preprocess(blankAsUnset, z.string().min(16).optional()),
  FILE_SIGNING_SECRET: z.preprocess(blankAsUnset, z.string().min(16).optional()),
  STORAGE_DIR: z.preprocess(blankAsUnset, z.string().optional()),
  OTP_DEV_MODE: Flag,
  DEVICE_GATEWAY: z.enum(['simulator']).default('simulator'),
  OFFER_TTL_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
  CORS_ORIGINS: z.string().default(DEV_CORS_ORIGINS),
  SIMULATOR_CONTROLS: z.preprocess(blankAsUnset, z.enum(['all', 'staff', 'off']).optional()),
  SERVE_STATIC: Flag,
  SEED_ON_EMPTY: Flag,
  ALLOW_INSECURE_DEMO: Flag,
  BOOTSTRAP_ADMIN_EMAIL: z.preprocess(
    blankAsUnset,
    z.string().trim().toLowerCase().email().optional(),
  ),
  BOOTSTRAP_ADMIN_PASSWORD: z.preprocess(blankAsUnset, z.string().optional()),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(0).default(30),
  TRUST_PROXY: z.preprocess(blankAsUnset, z.string().trim().optional()),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  SMTP_HOST: z.preprocess(blankAsUnset, z.string().trim().optional()),
  SMTP_PORT: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(65_535).optional()),
  SMTP_SECURE: Flag,
  SMTP_USER: z.preprocess(blankAsUnset, z.string().optional()),
  SMTP_PASS: z.preprocess(blankAsUnset, z.string().optional()),
  MAIL_FROM: z.preprocess(blankAsUnset, z.string().trim().optional()),
  TECHNICIAN_APP_URL: z.preprocess(blankAsUnset, z.string().url().optional()),
});

/** `false`, the number of proxies in front of the API, or the addresses those proxies have. */
export type TrustProxy = false | number | string[];

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  host: string;
  /** Postgres URL. Undefined means embedded PGlite at `pgliteDir`. */
  databaseUrl: string | undefined;
  /** Folder of the embedded database, or `memory://`. */
  pgliteDir: string;
  jwtSecret: string;
  fileSigningSecret: string;
  /** Key for hashing login codes at rest. Derived from the JWT secret, never the secret itself. */
  otpHashKey: string;
  storageDir: string;
  otpDevMode: boolean;
  deviceGateway: 'simulator';
  /** Who may use the simulator routes. Only meaningful while the gateway is the simulator. */
  simulatorControls: SimulatorControls;
  offerTtlMinutes: number;
  corsOrigins: string[];
  serveStatic: boolean;
  seedOnEmpty: boolean;
  /** Production mode with the demo shortcuts allowed (embedded database, dev OTP, seeding). */
  allowInsecureDemo: boolean;
  /** First admin to create at boot when the database has no admin yet. */
  bootstrapAdmin: { email: string; password: string } | null;
  /** Requests per minute per IP on each auth route. 0 disables the limit. */
  authRateLimitMax: number;
  trustProxy: TrustProxy;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  version: string;
  /** Outgoing mail server. Null: no email is sent (development shows the link instead). */
  smtp: SmtpConfig | null;
  /** Where technicians open the app; password links in emails point here. No trailing slash. */
  technicianAppUrl: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** TLS from the first byte (port 465). Otherwise STARTTLS when the server offers it. */
  secure: boolean;
  user: string | undefined;
  pass: string | undefined;
  /** Sender shown on emails, e.g. "Hexigo <no-reply@hexigo.example>". */
  from: string;
}

function smtpConfig(env: ParsedEnv): SmtpConfig | null {
  if (!env.SMTP_HOST) return null;
  if (!env.MAIL_FROM) {
    throw new ConfigError('MAIL_FROM must be set with SMTP_HOST: it is the sender on every email');
  }
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASS)) {
    throw new ConfigError('SMTP_USER and SMTP_PASS must be set together, or not at all');
  }
  const port = env.SMTP_PORT ?? 587;
  return {
    host: env.SMTP_HOST,
    port,
    secure: env.SMTP_SECURE ?? port === 465,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.MAIL_FROM,
  };
}

export class ConfigError extends Error {}

/** A separate key per purpose, so a leak of one use of the secret does not expose the others. */
function deriveKey(secret: string, purpose: string): string {
  return Buffer.from(hkdfSync('sha256', secret, 'fsm', purpose, 32)).toString('hex');
}

function productionSecret(name: string, value: string | undefined, devValue: string): string {
  if (!value) {
    throw new ConfigError(`${name} must be set when NODE_ENV=production`);
  }
  if (value === devValue) {
    throw new ConfigError(
      `${name} is the development value from .env.example, which is public. Set a secret of your own when NODE_ENV=production`,
    );
  }
  if (value.length < MIN_PRODUCTION_SECRET_LENGTH) {
    throw new ConfigError(
      `${name} must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters when NODE_ENV=production`,
    );
  }
  return value;
}

type ParsedEnv = z.infer<typeof Env>;

/**
 * Switches that are fine on a laptop and dangerous on a real deployment. In production each
 * one stops the boot, unless the operator says this is a throwaway demo.
 */
function refuseDemoShortcuts(env: ParsedEnv): void {
  const hint = 'or set ALLOW_INSECURE_DEMO=true if this is a throwaway demo with no real data';
  if (!env.DATABASE_URL) {
    throw new ConfigError(
      `DATABASE_URL must be set when NODE_ENV=production: the embedded database is for development. Point it at Postgres, ${hint}`,
    );
  }
  if (env.OTP_DEV_MODE) {
    throw new ConfigError(
      `OTP_DEV_MODE=true is refused when NODE_ENV=production: it hands the login code to whoever asks for it. Turn it off, ${hint}`,
    );
  }
  if (env.SEED_ON_EMPTY) {
    throw new ConfigError(
      `SEED_ON_EMPTY=true is refused when NODE_ENV=production: the demo accounts have a public password. Turn it off, ${hint}`,
    );
  }
}

const isCidr = (value: string): boolean => {
  const [address = '', prefix, ...rest] = value.split('/');
  const family = isIP(address);
  if (family === 0 || rest.length > 0) return false;
  if (prefix === undefined) return true;
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128);
};

/**
 * `TRUST_PROXY` decides whose `X-Forwarded-For` is believed. A plain "true" would believe
 * every client, which lets anyone pick the IP the rate limit counts against, so it is refused.
 */
export function parseTrustProxy(raw: string | undefined): TrustProxy {
  if (raw === undefined || raw === 'false' || raw === '0') return false;
  if (raw === 'true') {
    throw new ConfigError(
      'TRUST_PROXY=true is refused: it trusts X-Forwarded-For from any client, so anyone could fake their IP and slip past the login rate limit. Give the number of proxies in front of the API (for example 1) or their addresses (for example 10.0.0.0/8,127.0.0.1)',
    );
  }
  if (/^\d+$/.test(raw)) return Number(raw);
  const addresses = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const invalid = addresses.find((address) => !isCidr(address));
  if (invalid !== undefined || addresses.length === 0) {
    throw new ConfigError(
      `TRUST_PROXY must be false, a number of proxies, or a comma-separated list of proxy addresses or CIDR ranges. "${invalid ?? raw}" is none of these`,
    );
  }
  return addresses;
}

function bootstrapAdmin(env: ParsedEnv): AppConfig['bootstrapAdmin'] {
  const email = env.BOOTSTRAP_ADMIN_EMAIL;
  const password = env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email && !password) return null;
  if (!email || !password) {
    throw new ConfigError(
      'BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must be set together, or not at all',
    );
  }
  if (password.length < MIN_BOOTSTRAP_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new ConfigError(
      `BOOTSTRAP_ADMIN_PASSWORD must be ${MIN_BOOTSTRAP_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters`,
    );
  }
  return { email, password };
}

/** Parse configuration from an env-like object. Pure, so tests can call it with any input. */
export function parseConfig(source: Record<string, string | undefined>): AppConfig {
  const parsed = Env.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid environment:\n${lines.join('\n')}`);
  }
  const env = parsed.data;
  const isProduction = env.NODE_ENV === 'production';
  // The secrets are checked first and have no escape hatch: a demo is still on the internet.
  const jwtSecret = isProduction
    ? productionSecret('JWT_SECRET', env.JWT_SECRET, DEV_JWT_SECRET)
    : (env.JWT_SECRET ?? DEV_JWT_SECRET);
  const fileSigningSecret = isProduction
    ? productionSecret('FILE_SIGNING_SECRET', env.FILE_SIGNING_SECRET, DEV_FILE_SIGNING_SECRET)
    : (env.FILE_SIGNING_SECRET ?? DEV_FILE_SIGNING_SECRET);
  const allowInsecureDemo = isProduction && (env.ALLOW_INSECURE_DEMO ?? false);
  if (isProduction && !allowInsecureDemo) refuseDemoShortcuts(env);

  const pgliteDir = env.PGLITE_DIR ?? path.join(DEFAULT_DATA_DIR, 'pg');
  return {
    env: env.NODE_ENV,
    isProduction,
    port: env.PORT,
    host: env.HOST,
    databaseUrl: env.DATABASE_URL,
    pgliteDir,
    jwtSecret,
    fileSigningSecret,
    otpHashKey: deriveKey(jwtSecret, 'otp-hash'),
    storageDir: path.resolve(env.STORAGE_DIR ?? defaultStorageDir(env.DATABASE_URL, pgliteDir)),
    otpDevMode: env.OTP_DEV_MODE ?? !isProduction,
    deviceGateway: env.DEVICE_GATEWAY,
    simulatorControls: env.SIMULATOR_CONTROLS ?? (isProduction ? 'off' : 'all'),
    offerTtlMinutes: env.OFFER_TTL_MINUTES,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    serveStatic: env.SERVE_STATIC ?? isProduction,
    seedOnEmpty: env.SEED_ON_EMPTY ?? !isProduction,
    allowInsecureDemo,
    bootstrapAdmin: bootstrapAdmin(env),
    authRateLimitMax: env.NODE_ENV === 'test' ? 0 : env.AUTH_RATE_LIMIT_MAX,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    logLevel: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    version: process.env.npm_package_version ?? '0.1.0',
    smtp: smtpConfig(env),
    technicianAppUrl: (env.TECHNICIAN_APP_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  };
}

/** Load `.env` (working directory first, then the api package folder) and parse it. */
export function loadConfig(): AppConfig {
  dotenv.config({ quiet: true });
  dotenv.config({ path: path.join(API_ROOT, '.env'), quiet: true });
  return parseConfig(process.env);
}
