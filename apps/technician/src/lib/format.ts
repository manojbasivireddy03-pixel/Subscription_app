import { brand } from '@fsm/brand';
import { formatDate } from '@fsm/contract';

const pad = (n: number) => String(n).padStart(2, '0');

/** "9000000001" -> "+91 90000 00001". Anything that is not 10 digits is returned untouched. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length !== 10) return phone;
  return `${brand.dialPrefix} ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/** ISO timestamp -> "01 Mar 2025, 14:05" in the phone's time zone. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'No data';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'No data';
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${formatDate(day)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** ISO timestamp -> "14:05" in the phone's time zone. */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatCoords(point: { lat: number; lng: number }): string {
  return `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
}

/** 84 -> "84 m", 1432 -> "1.4 km" */
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/** 40.25 -> "40.3", 322 -> "322" */
export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Groups a 15-digit IMEI for reading aloud: "35693 80355 64380". */
export function groupDigits(value: string): string {
  return /^\d{15}$/.test(value) ? value.replace(/(\d{5})(?=\d)/g, '$1 ') : value;
}
