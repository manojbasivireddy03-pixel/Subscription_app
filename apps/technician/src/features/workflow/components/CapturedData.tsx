import {
  CalibrationPoint,
  DEVICE_TYPE_LABEL,
  DeviceHealth,
  DeviceType,
  LatLng,
  REPAIR_ACTION_LABEL,
  REPAIR_ISSUE_LABEL,
  RepairAction,
  RepairIssue,
  TANK_SHAPE_LABEL,
  TankShape,
  VEHICLE_TYPE_LABEL,
  VehicleType,
  type TicketStep,
} from '@fsm/contract';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { Card, LabelValue } from '@/components/ui/Card';
import { formatCoords, formatDateTime, formatNumber, groupDigits } from '@/lib/format';
import { Reading } from './DeviceReadings';

type Row = { label: string; value: ReactNode; stacked?: boolean };

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== ''
    ? value
    : typeof value === 'number'
      ? formatNumber(value)
      : null;

/** How each known field of a step's input is labelled and worded when read back. */
const FIELDS: Record<string, (value: unknown) => Row | null> = {
  vehicleType: (v) => {
    const p = VehicleType.safeParse(v);
    return p.success ? { label: 'Vehicle type', value: VEHICLE_TYPE_LABEL[p.data] } : null;
  },
  batteryVoltage: (v) =>
    typeof v === 'string' ? { label: 'Battery voltage', value: v.replace('V', ' V') } : null,
  imei: (v) =>
    typeof v === 'string'
      ? { label: 'IMEI', value: <span className="id-text">{groupDigits(v)}</span> }
      : null,
  deviceType: (v) => {
    const p = DeviceType.safeParse(v);
    return p.success ? { label: 'Device type', value: DEVICE_TYPE_LABEL[p.data] } : null;
  },
  simNumber: (v) => {
    const t = text(v);
    return t ? { label: 'SIM number', value: <span className="id-text">{t}</span> } : null;
  },
  issue: (v) => {
    const p = RepairIssue.safeParse(v);
    return p.success
      ? { label: 'Fault found', value: REPAIR_ISSUE_LABEL[p.data], stacked: true }
      : null;
  },
  actions: (v) => {
    const p = z.array(RepairAction).safeParse(v);
    if (!p.success || p.data.length === 0) return null;
    return {
      label: 'Action taken',
      stacked: true,
      value: (
        <ul className="list-disc pl-5">
          {p.data.map((action) => (
            <li key={action}>{REPAIR_ACTION_LABEL[action]}</li>
          ))}
        </ul>
      ),
    };
  },
  notes: (v) => {
    const t = text(v);
    return t ? { label: 'Notes', value: t, stacked: true } : null;
  },
  sensorSerial: (v) => {
    const t = text(v);
    return t ? { label: 'Fuel sensor serial', value: <span className="id-text">{t}</span> } : null;
  },
  tankCapacityLitres: (v) =>
    typeof v === 'number' ? { label: 'Tank capacity', value: `${formatNumber(v)} L` } : null,
  tankShape: (v) => {
    const p = TankShape.safeParse(v);
    return p.success ? { label: 'Tank shape', value: TANK_SHAPE_LABEL[p.data] } : null;
  },
  tankHeightMm: (v) =>
    typeof v === 'number' ? { label: 'Tank height', value: `${formatNumber(v)} mm` } : null,
  engineCutConfirmed: (v) =>
    v === true ? { label: 'Engine did not start while immobilised', value: 'Confirmed' } : null,
  angleConfirmed: (v) => (v === true ? { label: 'Camera angle', value: 'Confirmed' } : null),
  confirmed: (v) => (v === true ? { label: 'Level matches the gauge', value: 'Confirmed' } : null),
  phone: (v) => {
    const p = LatLng.safeParse(v);
    return p.success
      ? { label: 'Phone position', value: <span className="id-text">{formatCoords(p.data)}</span> }
      : null;
  },
};

/** A telemetry snapshot may have been trimmed by the API: every field is optional here. */
const Snapshot = DeviceHealth.partial();
type Snapshot = z.infer<typeof Snapshot>;

const SNAPSHOT_FIELDS = [
  'online',
  'ignition',
  'powerConnected',
  'location',
  'fuel',
  'camera',
  'relay',
];

/** Find the device reading stored with a check step, wherever the API put it. */
function findSnapshot(data: Record<string, unknown>): Snapshot | null {
  const candidates = [data, ...Object.values(data)];
  for (const candidate of candidates) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) continue;
    if (!SNAPSHOT_FIELDS.some((field) => field in candidate)) continue;
    const parsed = Snapshot.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return null;
}

function SnapshotCard({ snapshot }: { snapshot: Snapshot }) {
  const readings: ReactNode[] = [];
  if (snapshot.online !== undefined) {
    readings.push(
      <Reading
        key="status"
        label="Device status"
        value={snapshot.online ? 'Active' : 'Inactive'}
        verdict={snapshot.online ? 'good' : 'bad'}
      />,
    );
  }
  if (snapshot.ignition !== undefined) {
    readings.push(
      <Reading key="ignition" label="Ignition" value={snapshot.ignition ? 'On' : 'Off'} />,
    );
  }
  if (snapshot.powerConnected !== undefined) {
    readings.push(
      <Reading
        key="power"
        label="Power"
        value={snapshot.powerConnected ? 'Plugged in' : 'Unplugged'}
        verdict={snapshot.powerConnected ? 'good' : 'bad'}
      />,
    );
  }
  if (snapshot.simVerified !== undefined) {
    readings.push(
      <Reading
        key="sim"
        label="SIM"
        value={snapshot.simVerified ? 'Verified' : 'Not verified'}
        verdict={snapshot.simVerified ? 'good' : 'bad'}
      />,
    );
  }
  if (snapshot.relay) {
    readings.push(
      <Reading
        key="relay"
        label="Relay"
        value={snapshot.relay.state === 'NORMAL' ? 'Normal' : 'Immobilised'}
      />,
    );
  }
  if (snapshot.fuel?.raw != null) {
    readings.push(
      <Reading key="raw" label="Sensor reading" value={formatNumber(snapshot.fuel.raw)} />,
    );
  }
  if (snapshot.fuel?.litres != null) {
    readings.push(
      <Reading
        key="litres"
        label="Fuel level"
        value={`${formatNumber(snapshot.fuel.litres)}${
          snapshot.fuel.capacityLitres == null
            ? ''
            : ` / ${formatNumber(snapshot.fuel.capacityLitres)}`
        } L`}
      />,
    );
  }
  if (snapshot.camera) {
    readings.push(
      <Reading
        key="road"
        label="Road camera"
        value={snapshot.camera.roadOk ? 'Streaming' : 'No video'}
        verdict={snapshot.camera.roadOk ? 'good' : 'bad'}
      />,
      <Reading
        key="cabin"
        label="Cabin camera"
        value={snapshot.camera.cabinOk ? 'Streaming' : 'No video'}
        verdict={snapshot.camera.cabinOk ? 'good' : 'bad'}
      />,
      <Reading
        key="sd"
        label="Memory card"
        value={snapshot.camera.sdCardOk ? 'Healthy' : 'Fault'}
        verdict={snapshot.camera.sdCardOk ? 'good' : 'bad'}
      />,
    );
  }
  const location = snapshot.location;
  if (readings.length === 0 && !location) return null;

  return (
    <section className="rounded-card bg-card p-4 shadow-card" data-testid="captured-snapshot">
      <h3 className="text-label font-semibold tracking-wide text-muted uppercase">
        Device reading at the time
      </h3>
      {readings.length > 0 && <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-4">{readings}</dl>}
      {location && (
        <dl className="mt-3 border-t border-line pt-3">
          <Reading label="Device location" value={location.label ?? formatCoords(location)} />
        </dl>
      )}
      {snapshot.lastPacketAt && (
        <p className="mt-3 border-t border-line pt-3 text-label text-muted">
          Device data from {formatDateTime(snapshot.lastPacketAt)}
        </p>
      )}
    </section>
  );
}

function CalibrationTable({ points }: { points: CalibrationPoint[] }) {
  const sorted = [...points].sort((a, b) => a.litres - b.litres);
  return (
    <section className="rounded-card bg-card shadow-card" data-testid="captured-calibration">
      <h3 className="px-4 pt-4 text-label font-semibold tracking-wide text-muted uppercase">
        Calibration points
      </h3>
      <table className="mt-1 w-full text-left">
        <thead>
          <tr className="border-b border-line text-label text-muted">
            <th scope="col" className="py-2 pl-4 font-semibold">
              Volume
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Sensor reading
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {sorted.map((point) => (
            <tr key={point.litres}>
              <td className="id-text py-2.5 pl-4 text-body font-bold text-ink">
                {formatNumber(point.litres)} L
              </td>
              <td className="id-text py-2.5 pr-4 text-body font-semibold text-ink-soft">
                {formatNumber(point.raw)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * What a completed step captured, read back in plain words. The API stores "input plus
 * a telemetry snapshot"; anything it adds that we do not recognise is left out rather
 * than dumped on screen.
 */
export function CapturedData({ step }: { step: TicketStep }) {
  const data = step.data ?? {};
  const rows = Object.entries(FIELDS).flatMap(([key, toRow]) => {
    if (!(key in data)) return [];
    const row = toRow(data[key]);
    return row ? [row] : [];
  });
  const points = z.array(CalibrationPoint).safeParse(data.points);
  const snapshot = findSnapshot(data);

  if (rows.length === 0 && !points.success && !snapshot) {
    return (
      <Card className="text-body text-ink-soft" data-testid="captured-none">
        This step passed. It has no details to show.
      </Card>
    );
  }

  return (
    <>
      {rows.length > 0 && (
        <Card data-testid="captured-fields">
          <dl className="flex flex-col gap-3">
            {rows.map((row) => (
              <LabelValue key={row.label} label={row.label} stacked={row.stacked}>
                {row.value}
              </LabelValue>
            ))}
          </dl>
        </Card>
      )}
      {points.success && points.data.length > 0 && <CalibrationTable points={points.data} />}
      {snapshot && <SnapshotCard snapshot={snapshot} />}
    </>
  );
}
