import { ApiError, type ErrorCode } from '@fsm/contract';

const GENERIC = 'Something went wrong. Please try again.';

/**
 * Our own wording for errors whose server message is technical or absent.
 * Domain errors (wrong state, device problems, failed checks) keep the API's message,
 * which the contract guarantees is written for the technician.
 */
const OWN_COPY: Partial<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: 'Your session has ended. Sign in again to continue.',
  VALIDATION_ERROR: 'Some details are missing or not valid. Check them and try again.',
  RATE_LIMITED: 'Too many attempts. Wait a minute, then try again.',
  FILE_TOO_LARGE: 'That photo is too large. Retake it and try again.',
  UNSUPPORTED_FILE: 'That file type is not supported. Take the photo with the camera.',
  INTERNAL: 'Something went wrong on our side. Try again in a moment.',
};

/** True for messages that would leak codes or payloads onto the screen. */
function looksTechnical(message: string): boolean {
  return message.length === 0 || /[{}]|^\s*\[|\bRequest failed\b/.test(message);
}

export function isApiError(error: unknown, code?: ErrorCode): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

/** A sentence that is always safe to show to a technician. Never a code, never JSON. */
export function errorMessage(error: unknown, fallback: string = GENERIC): string {
  if (!(error instanceof ApiError)) return fallback;
  // Status 0 is the client's own "no connection" error and is already plain language.
  if (error.status === 0) return error.message;
  const own = OWN_COPY[error.code];
  if (own) return own;
  const message = error.message.trim();
  return looksTechnical(message) ? fallback : message;
}
