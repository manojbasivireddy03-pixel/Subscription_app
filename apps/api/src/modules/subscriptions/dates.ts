/** Calendar arithmetic on "YYYY-MM-DD" dates. Pure; no time zones involved. */

const DAY_MS = 24 * 60 * 60 * 1000;

function parse(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  return format(new Date(parse(day).getTime() + days * DAY_MS));
}

/**
 * Last day of cover for a term of `validityDays` that starts on `startsOn` (counted in), or
 * null for a lifetime plan.
 */
export function termEnd(startsOn: string, validityDays: number | null): string | null {
  return validityDays === null ? null : addDays(startsOn, validityDays - 1);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / DAY_MS);
}
