import { DEVICE_TYPE_LABEL, DeviceHealth, formatAgo } from '@fsm/contract';
import type { z } from 'zod';
import { formatCoordinates, formatDateTime, formatNumber } from '@/lib/format';

/** A telemetry snapshot as stored on a step: any subset of the live health shape. */
export const HealthSnapshot = DeviceHealth.deepPartial();
export type HealthSnapshot = z.infer<typeof HealthSnapshot>;

export const HEALTH_KEYS = [
  'online',
  'ignition',
  'powerConnected',
  'simVerified',
  'simNumber',
  'location',
  'lastPacketAt',
  'relay',
  'fuel',
  'camera',
  'identifier',
  'deviceType',
] as const satisfies ReadonlyArray<keyof DeviceHealth>;

export type ReadingKey =
  | 'device'
  | 'online'
  | 'sim'
  | 'power'
  | 'ignition'
  | 'location'
  | 'lastPacket'
  | 'relay'
  | 'relayTest'
  | 'fuelSensor'
  | 'fuelRaw'
  | 'fuelLevel'
  | 'roadCamera'
  | 'cabinCamera'
  | 'memoryCard';

export interface Reading {
  key: ReadingKey;
  label: string;
  value: string;
  /** Second line under the value, e.g. the SIM number or coordinates. */
  detail?: string;
  /** good and bad colour the value; the wording always carries the state too. */
  tone: 'good' | 'bad' | 'neutral';
}

const flag = (ok: boolean): Reading['tone'] => (ok ? 'good' : 'bad');

/**
 * Health as label / value readings, in a fixed order. Only fields present in the
 * input are returned, so the same function serves the live card and partial snapshots.
 * `live` phrases times relative to now ("3 minutes ago"); snapshots get the clock time.
 */
export function healthReadings(health: HealthSnapshot, options: { live: boolean }): Reading[] {
  const out: Reading[] = [];
  const when = (iso: string | null | undefined) =>
    options.live ? formatAgo(iso) : iso ? formatDateTime(iso) : 'No data';

  if (health.identifier !== undefined && !options.live) {
    out.push({
      key: 'device',
      label: 'Device',
      value: health.identifier,
      ...(health.deviceType ? { detail: DEVICE_TYPE_LABEL[health.deviceType] } : {}),
      tone: 'neutral',
    });
  }
  if (health.online !== undefined) {
    out.push({
      key: 'online',
      label: 'Device status',
      value: health.online ? 'Active' : 'Inactive',
      tone: flag(health.online),
    });
  }
  if (health.simVerified !== undefined || health.simNumber != null) {
    out.push({
      key: 'sim',
      label: 'SIM',
      value:
        health.simVerified === undefined
          ? (health.simNumber ?? 'Unknown')
          : health.simVerified
            ? 'Verified'
            : 'Not verified',
      ...(health.simVerified !== undefined && health.simNumber ? { detail: health.simNumber } : {}),
      tone: health.simVerified === undefined ? 'neutral' : flag(health.simVerified),
    });
  }
  if (health.powerConnected !== undefined) {
    out.push({
      key: 'power',
      label: 'Power',
      value: health.powerConnected ? 'Plugged in' : 'Unplugged',
      tone: flag(health.powerConnected),
    });
  }
  if (health.ignition !== undefined) {
    out.push({
      key: 'ignition',
      label: 'Ignition',
      value: health.ignition ? 'On' : 'Off',
      tone: 'neutral',
    });
  }
  if (health.location !== undefined) {
    const loc = health.location;
    const hasFix = loc !== null && loc.lat !== undefined && loc.lng !== undefined;
    const coords = hasFix ? formatCoordinates(loc.lat as number, loc.lng as number) : null;
    out.push({
      key: 'location',
      label: 'Location',
      value: coords ? (loc?.label ?? coords) : 'No GPS fix',
      ...(coords && loc?.label ? { detail: coords } : {}),
      tone: flag(coords !== null),
    });
  }
  if (health.lastPacketAt !== undefined) {
    out.push({
      key: 'lastPacket',
      label: 'Last packet',
      value: when(health.lastPacketAt),
      tone: health.lastPacketAt ? 'neutral' : 'bad',
    });
  }
  if (health.relay) {
    const relay = health.relay;
    if (relay.state !== undefined) {
      out.push({
        key: 'relay',
        label: 'Relay',
        value: relay.state === 'NORMAL' ? 'Normal' : 'Immobilised',
        ...(relay.lastCommand
          ? {
              detail: `Last command: ${relay.lastCommand === 'IMMOBILISE' ? 'immobilise' : 'mobilise'}`,
            }
          : {}),
        tone: flag(relay.state === 'NORMAL'),
      });
    }
    if (relay.testPassed !== undefined) {
      out.push({
        key: 'relayTest',
        label: 'Relay test',
        value: relay.testPassed ? 'Passed' : 'Not passed yet',
        tone: relay.testPassed ? 'good' : 'neutral',
      });
    }
  }
  if (health.fuel) {
    const fuel = health.fuel;
    if (fuel.paired !== undefined) {
      out.push({
        key: 'fuelSensor',
        label: 'Fuel sensor',
        value: fuel.paired ? 'Paired' : 'Not paired',
        ...(fuel.sensorSerial ? { detail: fuel.sensorSerial } : {}),
        tone: fuel.paired ? 'good' : 'neutral',
      });
    }
    // Until a sensor is paired there is nothing to read; "not paired" already says so.
    const reading = fuel.paired !== false;
    if (reading && fuel.raw !== undefined) {
      out.push({
        key: 'fuelRaw',
        label: 'Sensor reading',
        value: fuel.raw === null ? 'No reading' : formatNumber(fuel.raw),
        ...(fuel.updatedAt ? { detail: when(fuel.updatedAt) } : {}),
        tone: 'neutral',
      });
    }
    if (reading && fuel.litres !== undefined) {
      const capacity = fuel.capacityLitres != null ? ` / ${formatNumber(fuel.capacityLitres)}` : '';
      out.push({
        key: 'fuelLevel',
        label: 'Fuel level',
        value:
          fuel.litres === null ? 'Not calibrated' : `${formatNumber(fuel.litres)}${capacity} L`,
        tone: 'neutral',
      });
    }
  }
  if (health.camera) {
    const camera = health.camera;
    if (camera.roadOk !== undefined) {
      out.push({
        key: 'roadCamera',
        label: 'Road camera',
        value: camera.roadOk ? 'Streaming' : 'Fault',
        tone: flag(camera.roadOk),
      });
    }
    if (camera.cabinOk !== undefined) {
      out.push({
        key: 'cabinCamera',
        label: 'Cabin camera',
        value: camera.cabinOk ? 'Streaming' : 'Fault',
        tone: flag(camera.cabinOk),
      });
    }
    if (camera.sdCardOk !== undefined) {
      out.push({
        key: 'memoryCard',
        label: 'Memory card',
        value: camera.sdCardOk ? 'Healthy' : 'Fault',
        tone: flag(camera.sdCardOk),
      });
    }
  }
  return out;
}
