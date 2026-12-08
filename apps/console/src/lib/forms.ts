import type { ZodError, ZodIssue } from 'zod';

export type FieldErrors = Record<string, string>;

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && !value.trim());
}

function valueAt(values: unknown, path: ReadonlyArray<string | number>): unknown {
  let current: unknown = values;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

/** Turn a zod issue into a sentence a person can act on. Custom contract messages pass through. */
function describe(issue: ZodIssue, label: string, value: unknown): string {
  // Messages written in the contract (refinements) are already meant for people.
  if (issue.code === 'custom') return issue.message;
  if (isBlank(value)) return `${label} is required`;
  switch (issue.code) {
    case 'invalid_type':
      return `${label} is not valid`;
    case 'invalid_enum_value':
      return `Choose one of the listed options for ${label.toLowerCase()}`;
    case 'too_small':
      if (issue.type === 'string') {
        return `${label} must be at least ${issue.minimum} characters`;
      }
      if (issue.type === 'array') return `Add at least ${issue.minimum}`;
      return `${label} must be at least ${issue.minimum}`;
    case 'too_big':
      if (issue.type === 'string') return `${label} must be ${issue.maximum} characters or fewer`;
      if (issue.type === 'array') return `Add no more than ${issue.maximum} at a time`;
      return `${label} must be at most ${issue.maximum}`;
    case 'invalid_string':
      if (issue.validation === 'email') return 'Enter a valid email address';
      return `${label} is not in the expected format`;
    default:
      return issue.message;
  }
}

/**
 * Map a failed zod parse onto form fields. Keys are dot paths ("foPhone", "devices.2.identifier").
 * `labels` supplies the human name of each top-level field.
 */
export function zodFieldErrors(
  error: ZodError,
  values: unknown,
  labels: Record<string, string>,
): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.');
    if (!path || out[path]) continue;
    const leaf = String(issue.path[issue.path.length - 1] ?? '');
    const label = labels[path] ?? labels[leaf] ?? 'This field';
    out[path] = describe(issue, label, valueAt(values, issue.path));
  }
  return out;
}

/** Move keyboard focus to the first field with an error so the fix starts there. */
export function focusFirstError(form: HTMLElement | null, errors: FieldErrors): void {
  if (!form) return;
  for (const name of Object.keys(errors)) {
    const el = form.querySelector<HTMLElement>(`[name="${CSS.escape(name)}"]`);
    if (el) {
      el.focus();
      return;
    }
  }
}
