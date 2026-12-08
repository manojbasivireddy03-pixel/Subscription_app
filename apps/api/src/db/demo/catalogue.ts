import { completeImei, type DeviceType } from '@fsm/contract';

/**
 * Identifiers of the demo hardware. Everything here is invented: the IMEI prefix is not an
 * allocated range and the serial and SIM numbers follow a made-up scheme.
 *
 * Numbering: `owner * 100 + n`, where owner 0 is warehouse stock and 1 to 4 are the
 * technicians in seed order. Numbers 01 to 49 stay free in the holder's inventory;
 * 50 and up are consumed by the seeded tickets.
 */
const IMEI_BLOCK: Record<'AIS' | 'NON_AIS' | 'AIS_4G' | 'DASHCAM', string> = {
  AIS: '1',
  NON_AIS: '2',
  AIS_4G: '3',
  DASHCAM: '4',
};

const SERIAL_PREFIX: Record<'FUEL_SENSOR' | 'RELAY', string> = {
  FUEL_SENSOR: 'FS',
  RELAY: 'RL',
};

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

export function demoIdentifier(type: DeviceType, number: number): string {
  if (type === 'FUEL_SENSOR' || type === 'RELAY') return `${SERIAL_PREFIX[type]}-${pad(number, 6)}`;
  return completeImei(`359990${IMEI_BLOCK[type]}${pad(number, 7)}`);
}

/** Trackers and dashcams carry a SIM; sensors and relays do not. */
export function demoSimNumber(type: DeviceType, number: number): string | null {
  if (type === 'FUEL_SENSOR' || type === 'RELAY') return null;
  return `5755${IMEI_BLOCK[type]}${pad(number, 8)}`;
}

/** Free devices each Chennai technician holds after seeding, by type. */
export const FREE_PER_CHENNAI_TECHNICIAN: Record<DeviceType, number> = {
  AIS: 2,
  NON_AIS: 2,
  AIS_4G: 2,
  FUEL_SENSOR: 2,
  DASHCAM: 1,
  RELAY: 2,
};

export const FREE_PER_OTHER_TECHNICIAN: Record<DeviceType, number> = {
  AIS: 1,
  NON_AIS: 1,
  AIS_4G: 1,
  FUEL_SENSOR: 1,
  DASHCAM: 1,
  RELAY: 1,
};

export const IN_STOCK_PER_TYPE = 3;
