import { ERROR_HTTP_STATUS, type ErrorBody, type ErrorCode, type PhotoSlot } from '@fsm/contract';
import type { ZodError } from 'zod';

/** Any failure the API reports on purpose. The message is written for the person using the app. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return ERROR_HTTP_STATUS[this.code];
  }

  toBody(): ErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

export type FieldErrors = Record<string, string[]>;

/** Group zod issues by dotted field path. Issues on the value itself land in `formErrors`. */
export function zodFieldErrors(error: ZodError): {
  fieldErrors: FieldErrors;
  formErrors: string[];
} {
  const fieldErrors: FieldErrors = {};
  const formErrors: string[] = [];
  for (const issue of error.issues) {
    if (issue.path.length === 0) {
      formErrors.push(issue.message);
      continue;
    }
    (fieldErrors[issue.path.join('.')] ??= []).push(issue.message);
  }
  return { fieldErrors, formErrors };
}

export function validationErrorFromZod(error: ZodError): AppError {
  const details = zodFieldErrors(error);
  const first = Object.values(details.fieldErrors)[0]?.[0] ?? details.formErrors[0];
  return new AppError(
    'VALIDATION_ERROR',
    first ?? 'Some of the details entered are not valid',
    details,
  );
}

/** A validation failure on one named field, in the same shape zod failures produce. */
export function fieldError(field: string, message: string): AppError {
  return new AppError('VALIDATION_ERROR', message, {
    fieldErrors: { [field]: [message] },
    formErrors: [],
  });
}

export const notFound = (message = 'Not found') => new AppError('NOT_FOUND', message);
export const forbidden = (message = 'You do not have access to this') =>
  new AppError('FORBIDDEN', message);
export const unauthenticated = (message = 'Sign in to continue') =>
  new AppError('UNAUTHENTICATED', message);
export const invalidState = (message: string) => new AppError('INVALID_STATE', message);

/** A telemetry check that did not pass. Each failure is one sentence the technician can act on. */
export function checkFailed(failures: string[]): AppError {
  const message =
    failures.length === 1
      ? 'One check did not pass. Fix it and reload.'
      : `${failures.length} checks did not pass. Fix them and reload.`;
  return new AppError('CHECK_FAILED', message, { failures });
}

export function photosMissing(missing: PhotoSlot[], labels: string[]): AppError {
  return new AppError('PHOTOS_MISSING', `Upload the remaining photos: ${labels.join(', ')}`, {
    missing,
  });
}
