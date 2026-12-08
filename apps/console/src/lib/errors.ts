import { ApiError } from '@fsm/contract';

const GENERIC = 'Something went wrong. Try again.';

/**
 * Plain-language text for any failure. API messages are written to be shown as-is;
 * transport and server faults get our own wording so no status code reaches the screen.
 */
export function errorMessage(error: unknown, fallback: string = GENERIC): string {
  if (!(error instanceof ApiError)) return fallback;
  switch (error.code) {
    case 'UNAUTHENTICATED':
      return 'Your session has ended. Sign in again.';
    case 'FORBIDDEN':
      return 'Your role is not allowed to do this. Ask an admin if you need access.';
    case 'RATE_LIMITED':
      return 'Too many attempts. Wait a minute, then try again.';
    case 'INTERNAL':
      return error.status === 0
        ? error.message
        : 'The server could not complete this. Try again in a moment.';
    default:
      return error.message || fallback;
  }
}

/** Summary line for a form whose fields carry the individual messages. */
export const CHECK_FIELDS = 'Some details need fixing. Check the highlighted fields and try again.';

/** Field messages from a `VALIDATION_ERROR` response, first message per field. */
export function serverFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR') return {};
  const details = error.details;
  if (typeof details !== 'object' || details === null || !('fieldErrors' in details)) return {};
  const fieldErrors = details.fieldErrors;
  if (typeof fieldErrors !== 'object' || fieldErrors === null) return {};
  const out: Record<string, string> = {};
  for (const [path, messages] of Object.entries(fieldErrors)) {
    const first = Array.isArray(messages)
      ? messages.find((m): m is string => typeof m === 'string')
      : typeof messages === 'string'
        ? messages
        : undefined;
    // Nested paths arrive as "devices.0.identifier"; callers match on the full path or its head.
    if (first) out[path] = first;
  }
  return out;
}

export function isNotFound(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.code === 'NOT_FOUND' || error.code === 'DEVICE_NOT_FOUND')
  );
}
