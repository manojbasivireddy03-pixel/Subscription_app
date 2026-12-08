import { formatDate } from '@fsm/contract';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as "YYYY-MM-DD", the contract's DateOnly shape. */
export function toDateOnly(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayDateOnly(): string {
  return toDateOnly(new Date());
}

/** ("2026-06-30", 1) -> "2026-07-01". Calendar days; no time zones involved. */
export function addDaysTo(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** ISO timestamp to "01 Mar 2025" in the viewer's time zone. */
export function formatDay(iso: string): string {
  return formatDate(toDateOnly(new Date(iso)));
}

/** ISO timestamp to "01 Mar 2025, 14:05" in the viewer's time zone. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not yet';
  return `${formatDate(toDateOnly(date))}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "9000000001" -> "90000 00001"; anything else is returned untouched. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return 'Not provided';
  return /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

/** Whole numbers stay whole, everything else keeps at most `digits` decimals. */
export function formatNumber(value: number, digits = 1): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(digits)));
}

export function formatCoordinates(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** Whole rupees with Indian digit grouping: 125000 -> "₹1,25,000". */
export function formatInr(rupees: number): string {
  return INR.format(rupees);
}
