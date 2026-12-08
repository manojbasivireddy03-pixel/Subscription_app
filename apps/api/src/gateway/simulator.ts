import {
  CalibrationPoint,
  type DeviceHealth,
  type DeviceType,
  litresFromRaw,
  RelayCommand,
  type SimulatorPatch,
} from '@fsm/contract';
import { desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Clock } from '../core/clock';
import { AppError } from '../core/errors';
import type { Db } from '../db/client';
import { type DeviceRow, devices, simDevices, ticketDevices, tickets } from '../db/schema';
import { cityCentre, type CityCentre, DEFAULT_CITY } from './cities';
import type { DeviceGateway, SimulatorControls } from './types';

const TRACKER_TYPES: readonly DeviceType[] = ['AIS', 'NON_AIS', 'AIS_4G'];
/** Raw value a freshly paired sensor reports until the demo controls change it. */
const DEFAULT_FUEL_RAW = 1200;

/**
 * State of one simulated device. Every field has a default, so a device the simulator has
 * never seen behaves like a healthy unit fresh out of the box: online, SIM verified, power
 * connected, ignition off, GPS fix, relay normal, cameras healthy, fuel sensor unpaired.
 */
const SimState = z.object({
  online: z.boolean().default(true),
  /** When the device last went offline. Its last packet time while it stays offline. */
  lastSeenAt: z.string().nullable().default(null),
  ignition: z.boolean().default(false),
  powerConnected: z.boolean().default(true),
  simVerified: z.boolean().default(true),
  hasGpsFix: z.boolean().default(true),
  /** Set once the demo controls move the device. Until then it sits at its ticket's city centre. */
  location: z
    .object({ lat: z.number(), lng: z.number(), label: z.string().nullable() })
    .nullable()
    .default(null),
  relay: z
    .object({
      state: z.enum(['NORMAL', 'IMMOBILISED']).default('NORMAL'),
      immobiliseAcked: z.boolean().default(false),
      testPassed: z.boolean().default(false),
      lastCommand: RelayCommand.nullable().default(null),
      lastCommandAt: z.string().nullable().default(null),
    })
    .default({}),
  fuel: z
    .object({
      paired: z.boolean().default(false),
      sensorSerial: z.string().nullable().default(null),
      capacityLitres: z.number().nullable().default(null),
      raw: z.number().nullable().default(null),
      calibration: z.array(CalibrationPoint).nullable().default(null),
    })
    .default({}),
  camera: z
    .object({
      roadOk: z.boolean().default(true),
      cabinOk: z.boolean().default(true),
      sdCardOk: z.boolean().default(true),
    })
    .default({}),
});
type SimState = z.infer<typeof SimState>;

const isTracker = (type: DeviceType): boolean => TRACKER_TYPES.includes(type);
const reportsTelemetry = (type: DeviceType): boolean => isTracker(type) || type === 'DASHCAM';

function applyRelayCommand(state: SimState, command: RelayCommand, at: string): void {
  if (command === 'IMMOBILISE') {
    // A new immobilise starts a fresh test cycle.
    state.relay = {
      ...state.relay,
      state: 'IMMOBILISED',
      immobiliseAcked: true,
      testPassed: false,
    };
  } else {
    state.relay = {
      ...state.relay,
      state: 'NORMAL',
      testPassed: state.relay.testPassed || state.relay.immobiliseAcked,
    };
  }
  state.relay.lastCommand = command;
  state.relay.lastCommandAt = at;
}

function applyPairing(state: SimState, sensorSerial: string, capacityLitres: number): void {
  const sameSensor = state.fuel.sensorSerial === sensorSerial;
  state.fuel = {
    paired: true,
    sensorSerial,
    capacityLitres,
    raw: state.fuel.raw ?? DEFAULT_FUEL_RAW,
    // A different sensor reads differently, so the old table no longer applies.
    calibration: sameSensor ? state.fuel.calibration : null,
  };
}

function applyPatch(state: SimState, patch: SimulatorPatch, home: CityCentre, at: string): void {
  if (patch.online === false && state.online) state.lastSeenAt = at;
  if (patch.online !== undefined) state.online = patch.online;
  if (patch.ignition !== undefined) state.ignition = patch.ignition;
  if (patch.powerConnected !== undefined) state.powerConnected = patch.powerConnected;
  if (patch.simVerified !== undefined) state.simVerified = patch.simVerified;
  if (patch.hasGpsFix !== undefined) state.hasGpsFix = patch.hasGpsFix;
  if (patch.fuelRaw !== undefined) state.fuel.raw = patch.fuelRaw;
  if (patch.cameraRoadOk !== undefined) state.camera.roadOk = patch.cameraRoadOk;
  if (patch.cameraCabinOk !== undefined) state.camera.cabinOk = patch.cameraCabinOk;
  if (patch.sdCardOk !== undefined) state.camera.sdCardOk = patch.sdCardOk;
  applyLocationPatch(state, patch, home);
}

function applyLocationPatch(state: SimState, patch: SimulatorPatch, home: CityCentre): void {
  const moved = patch.lat !== undefined || patch.lng !== undefined;
  if (!moved && patch.locationLabel === undefined) return;
  const from = state.location ?? home;
  state.location = {
    lat: patch.lat ?? from.lat,
    lng: patch.lng ?? from.lng,
    // The old place name would be wrong for new coordinates.
    label: patch.locationLabel ?? (moved ? null : from.label),
  };
}

function toHealth(device: DeviceRow, state: SimState, home: CityCentre, now: Date): DeviceHealth {
  const lastPacketAt = state.online ? now.toISOString() : state.lastSeenAt;
  const tracker = isTracker(device.type);
  return {
    identifier: device.identifier,
    deviceType: device.type,
    online: state.online,
    ignition: state.ignition,
    powerConnected: state.powerConnected,
    simNumber: device.simNumber,
    simVerified: state.simVerified,
    location: state.hasGpsFix ? (state.location ?? home) : null,
    lastPacketAt,
    relay: tracker
      ? {
          state: state.relay.state,
          testPassed: state.relay.testPassed,
          lastCommand: state.relay.lastCommand,
          lastCommandAt: state.relay.lastCommandAt,
        }
      : null,
    fuel: tracker ? fuelHealth(state, lastPacketAt) : null,
    camera: device.type === 'DASHCAM' ? state.camera : null,
  };
}

function fuelHealth(state: SimState, lastPacketAt: string | null): DeviceHealth['fuel'] {
  const { paired, sensorSerial, capacityLitres, raw, calibration } = state.fuel;
  if (!paired) {
    return {
      paired: false,
      sensorSerial: null,
      raw: null,
      litres: null,
      capacityLitres: null,
      updatedAt: null,
    };
  }
  return {
    paired: true,
    sensorSerial,
    raw,
    litres: calibration && raw !== null ? litresFromRaw(calibration, raw) : null,
    capacityLitres,
    updatedAt: lastPacketAt,
  };
}

/**
 * Stands in for the telematics platform. State lives in `sim_devices`; only devices that
 * exist in inventory and report telemetry (trackers and dashcams) are known to it.
 */
export class SimulatorGateway implements DeviceGateway, SimulatorControls {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async getHealth(identifier: string): Promise<DeviceHealth | null> {
    const device = await this.findDevice(identifier);
    if (!device) return null;
    return this.health(device, await this.loadState(identifier));
  }

  sendRelayCommand(identifier: string, command: RelayCommand): Promise<DeviceHealth> {
    return this.change(identifier, (state, at) => {
      // An offline device never acknowledges, so nothing changes.
      if (state.online) applyRelayCommand(state, command, at);
    });
  }

  pairFuelSensor(
    identifier: string,
    sensorSerial: string,
    capacityLitres: number,
  ): Promise<DeviceHealth> {
    return this.change(identifier, (state) => {
      if (state.online) applyPairing(state, sensorSerial, capacityLitres);
    });
  }

  async setFuelCalibration(identifier: string, points: CalibrationPoint[]): Promise<void> {
    await this.change(identifier, (state) => {
      state.fuel.calibration = points;
    });
  }

  async patch(identifier: string, patch: SimulatorPatch): Promise<DeviceHealth | null> {
    const device = await this.findDevice(identifier);
    if (!device) return null;
    const home = await this.homeOf(device);
    return this.change(identifier, (state, at) => applyPatch(state, patch, home, at));
  }

  private async change(
    identifier: string,
    mutate: (state: SimState, at: string) => void,
  ): Promise<DeviceHealth> {
    const device = await this.findDevice(identifier);
    if (!device) throw new AppError('DEVICE_NOT_FOUND', `No device with identifier ${identifier}`);
    const state = await this.loadState(identifier);
    mutate(state, this.clock.now().toISOString());
    await this.saveState(identifier, state);
    return this.health(device, state);
  }

  private async health(device: DeviceRow, state: SimState): Promise<DeviceHealth> {
    return toHealth(device, state, await this.homeOf(device), this.clock.now());
  }

  private async findDevice(identifier: string): Promise<DeviceRow | null> {
    const [device] = await this.db
      .select()
      .from(devices)
      .where(eq(devices.identifier, identifier))
      .limit(1);
    return device && reportsTelemetry(device.type) ? device : null;
  }

  private async loadState(identifier: string): Promise<SimState> {
    const [row] = await this.db
      .select({ state: simDevices.state })
      .from(simDevices)
      .where(eq(simDevices.identifier, identifier))
      .limit(1);
    return SimState.parse(row?.state ?? {});
  }

  private async saveState(identifier: string, state: SimState): Promise<void> {
    const updatedAt = this.clock.now();
    await this.db
      .insert(simDevices)
      .values({ identifier, state, updatedAt })
      .onConflictDoUpdate({ target: simDevices.identifier, set: { state, updatedAt } });
  }

  /** City centre of the most recent ticket this device is tied to, or the default city. */
  private async homeOf(device: DeviceRow): Promise<CityCentre> {
    const [ticket] = await this.db
      .select({ city: tickets.city })
      .from(tickets)
      .leftJoin(ticketDevices, eq(ticketDevices.ticketId, tickets.id))
      .where(
        or(
          eq(ticketDevices.deviceId, device.id),
          eq(tickets.existingDeviceIdentifier, device.identifier),
          device.ticketId === null ? undefined : eq(tickets.id, device.ticketId),
        ),
      )
      .orderBy(desc(tickets.id))
      .limit(1);
    return cityCentre(ticket?.city ?? DEFAULT_CITY);
  }
}
