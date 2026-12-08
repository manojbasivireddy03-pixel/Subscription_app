import {
  CalibrationPoint,
  DEVICE_TYPE_LABEL,
  DeviceType,
  formatDate,
  haversineMetres,
  LatLng,
  REPAIR_ACTION_LABEL,
  REPAIR_ISSUE_LABEL,
  RepairAction,
  RepairIssue,
  RULES,
  type StepKey,
  TANK_SHAPE_LABEL,
  TankShape,
  type TicketStep,
  VEHICLE_TYPE_LABEL,
  VehicleType,
} from '@fsm/contract';
import { z } from 'zod';
import { formatCoordinates, formatDateTime, formatNumber } from '@/lib/format';
import {
  HEALTH_KEYS,
  HealthSnapshot,
  healthReadings,
  type Reading,
  type ReadingKey,
} from './health';

/** One labelled row of captured data. */
export interface EvidenceItem {
  label: string;
  value: string;
  /** Identifiers and measurements get tabular figures. */
  codeLike?: boolean;
  /** Long text spans the full row. */
  wide?: boolean;
}

/** Everything a step captured, shaped for display. Never raw JSON. */
export interface StepEvidence {
  /** What the technician entered or confirmed. */
  items: EvidenceItem[];
  /** Device telemetry the server recorded when it passed the check. */
  readings: Reading[];
  /** Fuel calibration table, if this step captured one. */
  calibration: CalibrationPoint[] | null;
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

type Formatter = (value: unknown) => EvidenceItem | null;

function text(label: string, options: { codeLike?: boolean; wide?: boolean } = {}): Formatter {
  return (value) =>
    typeof value === 'string' && value.trim()
      ? { label, value: value.trim(), ...options }
      : typeof value === 'number'
        ? { label, value: formatNumber(value), ...options }
        : null;
}

function measure(label: string, unit: string): Formatter {
  return (value) =>
    typeof value === 'number'
      ? { label, value: `${formatNumber(value)} ${unit}`, codeLike: true }
      : null;
}

function confirmation(label: string): Formatter {
  return (value) => (typeof value === 'boolean' ? { label, value: yesNo(value) } : null);
}

function lookup<T extends string>(
  label: string,
  schema: z.ZodType<T>,
  labels: Record<T, string>,
): Formatter {
  return (value) => {
    const parsed = schema.safeParse(value);
    return parsed.success ? { label, value: labels[parsed.data] } : null;
  };
}

const PhonePosition = LatLng.extend({ accuracyMetres: z.number().optional() });

/** Display order of known fields. The API stores step data as JSON, which keeps no order. */
const ORDER = [
  'issue',
  'actions',
  'notes',
  'vehicleType',
  'batteryVoltage',
  'imei',
  'identifier',
  'deviceType',
  'simNumber',
  'sensorSerial',
  'sensorIdentifier',
  'tankCapacityLitres',
  'tankShape',
  'tankHeightMm',
  'phone',
  'distanceMetres',
  'engineCutConfirmed',
  'angleConfirmed',
  'confirmed',
  'litres',
];
const orderOf = (key: string) => {
  const index = ORDER.indexOf(key);
  return index === -1 ? ORDER.length : index;
};

/** Fields from the contract's STEP_INPUT schemas (plus a few the server may add), with labels. */
const KNOWN: Record<string, Formatter> = {
  vehicleType: lookup('Vehicle type', VehicleType, VEHICLE_TYPE_LABEL),
  batteryVoltage: (value) =>
    typeof value === 'string'
      ? { label: 'Battery voltage', value: value.replace(/^(\d+)V$/, '$1 V') }
      : null,
  imei: text('IMEI', { codeLike: true }),
  issue: lookup('Fault found', RepairIssue, REPAIR_ISSUE_LABEL),
  actions: (value) => {
    const parsed = z.array(RepairAction).safeParse(value);
    return parsed.success && parsed.data.length > 0
      ? {
          label: 'Action taken',
          value: parsed.data.map((action) => REPAIR_ACTION_LABEL[action]).join(', '),
          wide: true,
        }
      : null;
  },
  notes: text('Technician notes', { wide: true }),
  phone: (value) => {
    const parsed = PhonePosition.safeParse(value);
    if (!parsed.success) return null;
    const { lat, lng, accuracyMetres } = parsed.data;
    const accuracy =
      accuracyMetres === undefined ? '' : ` (accurate to ${Math.round(accuracyMetres)} m)`;
    return {
      label: 'Phone position',
      value: `${formatCoordinates(lat, lng)}${accuracy}`,
      codeLike: true,
    };
  },
  engineCutConfirmed: confirmation('Engine cut confirmed by technician'),
  angleConfirmed: confirmation('Camera angle confirmed by technician'),
  confirmed: confirmation('Level matches the gauge'),
  litres: measure('Level the device reported', 'L'),
  sensorSerial: text('Sensor serial', { codeLike: true }),
  tankCapacityLitres: measure('Tank capacity', 'L'),
  tankShape: lookup('Tank shape', TankShape, TANK_SHAPE_LABEL),
  tankHeightMm: measure('Tank height', 'mm'),
  distanceMetres: (value) =>
    typeof value === 'number'
      ? {
          label: 'Device to phone distance',
          value: `${Math.round(value)} m (limit ${RULES.locationToleranceMetres} m)`,
          codeLike: true,
        }
      : null,
  simNumber: text('SIM number', { codeLike: true }),
  deviceType: lookup('Device type', DeviceType, DEVICE_TYPE_LABEL),
  identifier: text('Identifier', { codeLike: true }),
  sensorIdentifier: text('Sensor serial', { codeLike: true }),
};

/**
 * Bookkeeping the server stores next to the evidence. The step row already shows when it
 * was completed, and the photos step is shown as the photos themselves.
 */
const IGNORED = new Set(['checkedAt', 'slots']);

const ACRONYMS: Record<string, string> = {
  imei: 'IMEI',
  sim: 'SIM',
  gps: 'GPS',
  id: 'ID',
  sd: 'SD',
  iot: 'IoT',
};

/** "lastPacketAt" -> "Last packet at", "sim_number" -> "SIM number". */
export function humanise(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => ACRONYMS[word] ?? word);
  const sentence = words.join(' ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ENUM_LIKE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$|^[A-Z]{3,}$/;

function primitive(value: string | number | boolean): string {
  if (typeof value === 'boolean') return yesNo(value);
  if (typeof value === 'number') return formatNumber(value, 2);
  if (ISO_DATE_TIME.test(value)) return formatDateTime(value);
  if (DATE_ONLY.test(value)) return formatDate(value);
  if (ENUM_LIKE.test(value)) return humanise(value);
  return value;
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** Readable rows for a field we have no specific label for. Nested objects become their own rows. */
function generic(key: string, value: unknown, depth = 0): EvidenceItem[] {
  const label = humanise(key);
  if (value === null || value === undefined || value === '') return [];
  if (isPrimitive(value)) return [{ label, value: primitive(value) }];
  if (Array.isArray(value)) {
    const parts = value.filter(isPrimitive).map(primitive);
    if (parts.length > 0) return [{ label, value: parts.join(', '), wide: parts.length > 3 }];
    return value.length > 0 ? [{ label, value: `${value.length} recorded` }] : [];
  }
  if (typeof value === 'object' && depth < 2) {
    return Object.entries(value).flatMap(([childKey, childValue]) =>
      generic(childKey, childValue, depth + 1).map((item) => ({
        ...item,
        label: `${label}: ${item.label.charAt(0).toLowerCase()}${item.label.slice(1)}`,
      })),
    );
  }
  return [];
}

/** The readings each check step is actually judged on; others in the snapshot are noise there. */
const FOCUS: Partial<Record<StepKey, ReadingKey[]>> = {
  CONNECTIVITY: ['online', 'sim', 'lastPacket'],
  POWER_1: ['online', 'power', 'ignition'],
  POWER_2: ['online', 'power', 'ignition'],
  LOCATION: ['location', 'lastPacket'],
  RELAY: ['relay', 'relayTest'],
  CAMERA_CHECK: ['roadCamera', 'cabinCamera', 'memoryCard'],
  FUEL_BASIC: ['fuelSensor'],
  FUEL_PAIRING: ['fuelSensor', 'fuelRaw'],
  FUEL_CALIBRATION: ['fuelRaw', 'fuelLevel'],
  FUEL_VERIFY: ['fuelLevel', 'fuelRaw'],
};

/** Health fields that only telemetry has. A SIM number or identifier alone is plain step data. */
const TELEMETRY_KEYS: readonly string[] = HEALTH_KEYS.filter(
  (key) => key !== 'identifier' && key !== 'deviceType' && key !== 'simNumber',
);

function looksLikeHealth(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.keys(value).some((key) => TELEMETRY_KEYS.includes(key));
}

function snapshotReadings(value: Record<string, unknown>, step: StepKey): Reading[] | null {
  const parsed = HealthSnapshot.safeParse(value);
  if (!parsed.success) return null;
  const all = healthReadings(parsed.data, { live: false });
  const focus = FOCUS[step];
  if (!focus) return all;
  const focused = all.filter((reading) => focus.includes(reading.key));
  return focused.length > 0 ? focused : all;
}

/**
 * Turn a step's stored `data` into labelled rows, telemetry readings and a calibration
 * table. The shape of `data` varies per step and the contract types it as an open record,
 * so this reads defensively: known fields get proper labels, a telemetry snapshot is found
 * wherever the server put it, and anything else is still shown with a readable label.
 */
export function describeStep(step: TicketStep): StepEvidence {
  const evidence: StepEvidence = { items: [], readings: [], calibration: null };
  const data = step.data;
  if (!data) return evidence;

  let phone: LatLng | null = null;
  let deviceLocation: LatLng | null = null;
  const rest: Record<string, unknown> = { ...data };

  const takeHealth = (value: Record<string, unknown>): boolean => {
    const readings = snapshotReadings(value, step.key);
    if (!readings) return false;
    evidence.readings.push(...readings);
    const location = LatLng.safeParse(value.location);
    if (location.success) deviceLocation = location.data;
    return true;
  };

  // Telemetry stored flat on the step...
  if (looksLikeHealth(rest)) {
    const flat: Record<string, unknown> = {};
    for (const key of TELEMETRY_KEYS) {
      if (key in rest) flat[key] = rest[key];
    }
    if (takeHealth(flat)) for (const key of Object.keys(flat)) delete rest[key];
  }
  // ...or nested under one key (whatever the server calls it).
  for (const [key, value] of Object.entries(rest)) {
    if (looksLikeHealth(value) && takeHealth(value)) delete rest[key];
  }

  const entries = Object.entries(rest).sort(([a], [b]) => orderOf(a) - orderOf(b));
  for (const [key, value] of entries) {
    if (IGNORED.has(key)) continue;
    if (key === 'points') {
      const points = z.array(CalibrationPoint).safeParse(value);
      if (points.success) {
        evidence.calibration = [...points.data].sort((a, b) => a.litres - b.litres);
        continue;
      }
    }
    if (key === 'phone') {
      const parsed = LatLng.safeParse(value);
      if (parsed.success) phone = parsed.data;
    }
    const known = KNOWN[key]?.(value);
    if (known) evidence.items.push(known);
    else evidence.items.push(...generic(key, value));
  }

  // Context for the reviewer on the location check. The server has already decided pass or fail.
  if (step.key === 'LOCATION' && phone && deviceLocation && !('distanceMetres' in data)) {
    const metres = Math.round(haversineMetres(phone, deviceLocation));
    evidence.items.push({
      label: 'Device to phone distance',
      value: `${metres} m (limit ${RULES.locationToleranceMetres} m)`,
      codeLike: true,
    });
  }

  return evidence;
}

export function hasEvidence(evidence: StepEvidence): boolean {
  return evidence.items.length > 0 || evidence.readings.length > 0 || evidence.calibration !== null;
}
