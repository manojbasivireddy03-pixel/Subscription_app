import { z } from 'zod';

/**
 * Every non-2xx response has this body: `{ "error": { code, message, details? } }`.
 * `message` is written for the technician and is safe to show as-is.
 */
export const ErrorCode = z.enum([
  'UNAUTHENTICATED', // 401 missing/expired token
  'FORBIDDEN', // 403 wrong role, or not the assignee
  'NOT_FOUND', // 404
  'VALIDATION_ERROR', // 400 body/query/params failed schema validation
  'INVALID_OTP', // 400 wrong, expired or used OTP, or the number is locked after wrong attempts
  'INVALID_CREDENTIALS', // 401 wrong email/password
  'RATE_LIMITED', // 429 too many requests from one address, or too many login codes for one phone
  'OFFER_UNAVAILABLE', // 409 another technician accepted first, or the offer expired
  'INVALID_STATE', // 409 the ticket is not in a state that allows this action
  'STEP_LOCKED', // 409 an earlier step must be completed first
  'CHECK_FAILED', // 422 live device telemetry did not meet the step's conditions
  'DEVICE_NOT_FOUND', // 404 identifier is not known to inventory
  'DEVICE_NOT_IN_INVENTORY', // 409 device exists but this technician does not hold it
  'DEVICE_PLAN_MISMATCH', // 400 device type does not match the plan on the ticket
  'DEVICE_UNAVAILABLE', // 409 device is held by someone else, installed, or lost
  'PHOTOS_MISSING', // 422 required photos not uploaded
  'FILE_TOO_LARGE', // 413
  'UNSUPPORTED_FILE', // 415
  'INTERNAL', // 500
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorBody = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    /**
     * CHECK_FAILED: `{ failures: string[] }`, one line per unmet condition.
     * VALIDATION_ERROR: `{ fieldErrors: Record<string, string[]> }`.
     * PHOTOS_MISSING: `{ missing: PhotoSlot[] }`.
     */
    details: z.unknown().optional(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  INVALID_OTP: 400,
  INVALID_CREDENTIALS: 401,
  RATE_LIMITED: 429,
  OFFER_UNAVAILABLE: 409,
  INVALID_STATE: 409,
  STEP_LOCKED: 409,
  CHECK_FAILED: 422,
  DEVICE_NOT_FOUND: 404,
  DEVICE_NOT_IN_INVENTORY: 409,
  DEVICE_PLAN_MISMATCH: 400,
  DEVICE_UNAVAILABLE: 409,
  PHOTOS_MISSING: 422,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_FILE: 415,
  INTERNAL: 500,
};

/** Thrown by the typed client for any non-2xx response. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Lines to show under the message for CHECK_FAILED responses. */
  get failures(): string[] {
    const d = this.details as { failures?: unknown } | undefined;
    return Array.isArray(d?.failures)
      ? d.failures.filter((f): f is string => typeof f === 'string')
      : [];
  }
}
