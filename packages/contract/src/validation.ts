import { z } from 'zod';

/** Luhn checksum, used by IMEI numbers. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** A 15-digit IMEI with a valid check digit. */
export function isValidImei(value: string): boolean {
  return /^\d{15}$/.test(value) && luhnValid(value);
}

/** Append the Luhn check digit to a 14-digit IMEI body. Handy for seeds and tests. */
export function completeImei(body14: string): string {
  if (!/^\d{14}$/.test(body14)) throw new Error('IMEI body must be 14 digits');
  for (let d = 0; d <= 9; d += 1) {
    const candidate = `${body14}${d}`;
    if (luhnValid(candidate)) return candidate;
  }
  throw new Error('unreachable');
}

/** "tn 09-bx 4521" -> "TN09BX4521" */
export function normaliseVehicleNumber(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Indian registration plate, normalised: state(2) + RTO(1-2) + series(0-3) + number(4). */
export const VEHICLE_NUMBER_RE = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/;

export const VehicleNumber = z
  .string()
  .transform(normaliseVehicleNumber)
  .refine((v) => VEHICLE_NUMBER_RE.test(v), 'Enter a valid vehicle number, e.g. TN09BX4521');

/** 10-digit Indian mobile number, digits only. */
export const Phone = z
  .string()
  .transform((v) => v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''))
  .refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit mobile number');

export const Imei = z
  .string()
  .transform((v) => v.replace(/\s/g, ''))
  .refine(isValidImei, 'IMEI must be 15 digits with a valid check digit');

/** Serial numbers for hardware without an IMEI (fuel sensors, relays). */
export const SerialNumber = z
  .string()
  .transform((v) => v.trim().toUpperCase())
  .refine((v) => /^[A-Z0-9-]{6,24}$/.test(v), 'Enter a valid serial number');

/** Either an IMEI or a serial number; what inventory calls a device identifier. */
export const DeviceIdentifier = z
  .string()
  .transform((v) => v.replace(/\s/g, '').toUpperCase())
  .refine(
    (v) => isValidImei(v) || /^[A-Z0-9-]{6,24}$/.test(v),
    'Enter a valid IMEI or serial number',
  );

/** Calendar date without time, "YYYY-MM-DD". */
export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

/** ISO-8601 timestamp. */
export const IsoDateTime = z.string().datetime({ offset: true });

/** Great-circle distance in metres. */
export function haversineMetres(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
