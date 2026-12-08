import {
  completeImei,
  type CreateTicketBody,
  type DeviceStatus,
  type DeviceType,
} from '@fsm/contract';
import { type DeviceRow, devices, type UserRow, users } from '../../src/db/schema';
import type { TestApp } from './app';

/** A user plus a ready-made session token, so tests skip the login round trip. */
export interface Person {
  id: string;
  name: string;
  token: string;
  row: UserRow;
}

export interface World {
  sales: Person;
  admin: Person;
  /** Chennai, online. */
  techA: Person;
  /** Chennai, online. */
  techB: Person;
  /** Chennai, offline. */
  techOffline: Person;
  /** Bengaluru, online. */
  techBlr: Person;
}

type NewUser = typeof users.$inferInsert;

let phoneCounter = 0;
let deviceCounter = 0;

/** A fresh, valid technician phone number. */
export function nextPhone(): string {
  phoneCounter += 1;
  return `98${String(phoneCounter).padStart(8, '0')}`;
}

/** A fresh identifier of the right shape for the device type: IMEI or serial number. */
export function nextIdentifier(type: DeviceType): string {
  deviceCounter += 1;
  if (type === 'FUEL_SENSOR') return `FS-T${String(deviceCounter).padStart(5, '0')}`;
  if (type === 'RELAY') return `RL-T${String(deviceCounter).padStart(5, '0')}`;
  return completeImei(`86000000${String(deviceCounter).padStart(6, '0')}`);
}

export async function addUser(t: TestApp, values: Omit<NewUser, 'createdAt'>): Promise<Person> {
  const [row] = await t.ctx.db
    .insert(users)
    .values({ ...values, createdAt: t.clock.now() })
    .returning();
  if (!row) throw new Error('user insert returned no row');
  return {
    id: row.id,
    name: row.name,
    row,
    token: t.app.jwt.sign({ sub: row.id, role: row.role }),
  };
}

export function addTechnician(
  t: TestApp,
  options: { name?: string; city?: string; isOnline?: boolean } = {},
): Promise<Person> {
  return addUser(t, {
    role: 'TECHNICIAN',
    name: options.name ?? 'Test Technician',
    phone: nextPhone(),
    city: options.city ?? 'Chennai',
    isOnline: options.isOnline ?? true,
  });
}

/** Two staff and four technicians, mirroring the shape of the demo data. */
export async function createWorld(t: TestApp): Promise<World> {
  return {
    sales: await addUser(t, { role: 'SALES', name: 'Sales Person', email: 'sales@test.example' }),
    admin: await addUser(t, { role: 'ADMIN', name: 'Admin Person', email: 'admin@test.example' }),
    techA: await addTechnician(t, { name: 'Tech A' }),
    techB: await addTechnician(t, { name: 'Tech B' }),
    techOffline: await addTechnician(t, { name: 'Tech Offline', isOnline: false }),
    techBlr: await addTechnician(t, { name: 'Tech Bengaluru', city: 'Bengaluru' }),
  };
}

export interface NewDevice {
  type: DeviceType;
  /** Holder; the device is then WITH_TECHNICIAN unless `status` says otherwise. */
  holder?: Person;
  status?: DeviceStatus;
  identifier?: string;
  vehicleNumber?: string;
}

export async function addDevice(t: TestApp, device: NewDevice): Promise<DeviceRow> {
  const [row] = await t.ctx.db
    .insert(devices)
    .values({
      identifier: device.identifier ?? nextIdentifier(device.type),
      type: device.type,
      status: device.status ?? (device.holder ? 'WITH_TECHNICIAN' : 'IN_STOCK'),
      holderId: device.holder?.id ?? null,
      simNumber: device.type === 'FUEL_SENSOR' || device.type === 'RELAY' ? null : '5755000000001',
      vehicleNumber: device.vehicleNumber ?? null,
      updatedAt: t.clock.now(),
    })
    .returning();
  if (!row) throw new Error('device insert returned no row');
  return row;
}

let vehicleCounter = 0;

/** A fresh, valid registration number. */
export function nextVehicleNumber(): string {
  vehicleCounter += 1;
  return `TN01AB${String(vehicleCounter).padStart(4, '0')}`;
}

export function ticketBody(overrides: Partial<CreateTicketBody> = {}): CreateTicketBody {
  return {
    type: 'INSTALLATION',
    plan: 'AIS',
    vehicleNumber: nextVehicleNumber(),
    foName: 'Test Fleet Owner',
    foPhone: '9876500000',
    appointmentFrom: '2026-06-18',
    appointmentTo: '2026-06-19',
    city: 'Chennai',
    state: 'Tamil Nadu',
    streetAddress: '1 Test Street',
    ...overrides,
  };
}
