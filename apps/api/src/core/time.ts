/**
 * "This week" and "this month" follow the calendar where the technicians work (India, UTC+05:30),
 * not the server's timezone.
 */
const BUSINESS_UTC_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toBusinessTime(instant: Date): Date {
  return new Date(instant.getTime() + BUSINESS_UTC_OFFSET_MS);
}

function fromBusinessMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - BUSINESS_UTC_OFFSET_MS);
}

export function startOfBusinessMonth(now: Date): Date {
  const local = toBusinessTime(now);
  return fromBusinessMidnight(local.getUTCFullYear(), local.getUTCMonth(), 1);
}

/** Weeks start on Monday. */
export function startOfBusinessWeek(now: Date): Date {
  const local = toBusinessTime(now);
  const daysSinceMonday = (local.getUTCDay() + 6) % 7;
  const midnight = fromBusinessMidnight(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  return new Date(midnight.getTime() - daysSinceMonday * DAY_MS);
}

/** Calendar date ("YYYY-MM-DD") in business time, `offsetDays` away from `now`. */
export function businessDate(now: Date, offsetDays = 0): string {
  return toBusinessTime(new Date(now.getTime() + offsetDays * DAY_MS))
    .toISOString()
    .slice(0, 10);
}
