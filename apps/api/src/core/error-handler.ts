import { API_PREFIX, type ErrorCode } from '@fsm/contract';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError, validationErrorFromZod } from './errors';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  413: 'FILE_TOO_LARGE',
  415: 'UNSUPPORTED_FILE',
  429: 'RATE_LIMITED',
};

const FRAMEWORK_MESSAGE: Partial<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: 'The request could not be read. Check what you entered and try again.',
  FILE_TOO_LARGE: 'That file is too large. Photos can be up to 8 MB.',
  UNSUPPORTED_FILE: 'That kind of file is not supported here.',
};

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === 'number' ? status : undefined;
}

const MAX_CAUSE_DEPTH = 3;
/** Five characters with a digit among them: "23505", "42P01". Node's "EPIPE" is not one. */
const isSqlState = (code: unknown): code is string =>
  typeof code === 'string' && /^(?=.*\d)[0-9A-Z]{5}$/.test(code);

/** The error and its causes, outermost first: the ORM wraps what the driver threw. */
function causeChain(error: unknown): object[] {
  const chain: object[] = [];
  for (let current = error; chain.length < MAX_CAUSE_DEPTH;) {
    if (typeof current !== 'object' || current === null) break;
    chain.push(current);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

/** SQLSTATE of a database error, whether thrown by the driver or wrapped by the ORM. */
function sqlState(error: unknown): string | undefined {
  for (const link of causeChain(error)) {
    const { code } = link as { code?: unknown };
    if (isSqlState(code)) return code;
  }
  return undefined;
}

/** What may be logged about a failed query: never the values that were bound to it. */
export interface DatabaseFailure {
  /** SQLSTATE from the driver, when there is one. */
  code: string | undefined;
  /** The driver's own message, e.g. `relation "x" does not exist`. */
  message: string;
  /** The statement with its placeholders ($1, $2...). */
  query: string | undefined;
}

/**
 * Recognise a failed query. The ORM's error message is the SQL followed by every bound
 * value (names, phone numbers, addresses), and the driver's `detail` quotes row contents,
 * so neither may reach a log or a response. Null for anything that is not a database error.
 */
export function databaseFailure(error: unknown): DatabaseFailure | null {
  const chain = causeChain(error);
  const failedQuery = chain.find(
    (link): link is { query: string; params: unknown } =>
      typeof (link as { query?: unknown }).query === 'string' && 'params' in link,
  );
  const driverError = chain.find(
    (link) => link !== failedQuery && isSqlState((link as { code?: unknown }).code),
  );
  if (!failedQuery && !driverError) return null;
  const driverMessage = (driverError as { message?: unknown } | undefined)?.message;
  return {
    code: sqlState(error),
    message: typeof driverMessage === 'string' ? driverMessage : 'query failed',
    query: failedQuery?.query,
  };
}

/**
 * Last line of defence for input the schemas let through but Postgres will not store
 * (class 22, e.g. a NUL byte in text) and for two requests racing to create the same row.
 */
function fromDatabaseError(error: unknown): AppError | null {
  const state = sqlState(error);
  if (state?.startsWith('22')) {
    return new AppError('VALIDATION_ERROR', 'One of the values sent cannot be stored. Check it.');
  }
  if (state === '23505') {
    return new AppError(
      'INVALID_STATE',
      'This was just changed by someone else. Reload and retry.',
    );
  }
  return null;
}

/** Turn anything thrown into an AppError. Unknown failures become INTERNAL and hide their text. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) return validationErrorFromZod(error);
  const databaseError = fromDatabaseError(error);
  if (databaseError) return databaseError;
  // Errors raised by Fastify and its plugins (bad JSON, oversized upload...) carry a 4xx status.
  const code = CODE_BY_STATUS[statusOf(error) ?? 0];
  if (code) {
    const fallback = error instanceof Error ? error.message : 'Request failed';
    return new AppError(code, FRAMEWORK_MESSAGE[code] ?? fallback);
  }
  return new AppError('INTERNAL', 'Something went wrong on our side. Please try again.');
}

function exposeCause(app: FastifyInstance, original: unknown, appError: AppError): AppError {
  const hidden = appError.code === 'INTERNAL' && original instanceof Error;
  if (!hidden || app.ctx.config.isProduction) return appError;
  // A failed query's message carries the row it was writing. That stays out of every response.
  if (databaseFailure(original)) return appError;
  // Outside production, say what actually broke: this is how contract drift shows up in tests.
  return new AppError('INTERNAL', original.message);
}

/** Where in our code the error was raised, without the message line(s) that precede the frames. */
function stackFrames(error: unknown): string | undefined {
  const stack = error instanceof Error ? error.stack : undefined;
  const firstFrame = stack?.indexOf('\n    at ') ?? -1;
  return stack && firstFrame >= 0 ? stack.slice(firstFrame + 1) : undefined;
}

/**
 * What to hand the logger for an unexpected failure. A failed query is reduced to what is
 * safe to keep: passing the error itself would put its message, and with it every bound
 * value, in the log.
 */
export function loggable(error: unknown): Record<string, unknown> {
  const database = databaseFailure(error);
  return database ? { database, stack: stackFrames(error) } : { err: error };
}

export function isApiPath(url: string): boolean {
  return url === API_PREFIX || url.startsWith(`${API_PREFIX}/`) || url.startsWith('/api/');
}

export function sendError(reply: FastifyReply, error: AppError): FastifyReply {
  return reply.status(error.status).type('application/json').send(error.toBody());
}

export function routeNotFound(request: FastifyRequest): AppError {
  return new AppError('NOT_FOUND', `No route for ${request.method} ${request.url.split('?')[0]}`);
}

/** Every non-2xx response leaves through here as `{ error: { code, message, details? } }`. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const appError = toAppError(error);
    if (appError.code === 'INTERNAL') request.log.error(loggable(error), 'request failed');
    return sendError(reply, exposeCause(app, error, appError));
  });
}
