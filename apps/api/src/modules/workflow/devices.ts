import type { DeviceHealth, WorkflowKey } from '@fsm/contract';
import { and, eq, ne, notInArray } from 'drizzle-orm';
import type { Actor } from '../../core/auth';
import type { Ctx } from '../../core/context';
import { AppError } from '../../core/errors';
import type { Db } from '../../db/client';
import { type DeviceRow, devices, ticketDevices, type TicketRow, tickets } from '../../db/schema';

/** The fuel sensor is bound under its own workflow; every other workflow binds the tracker. */
const FUEL_WORKFLOW: WorkflowKey = 'FUEL_SENSOR';

export async function findDeviceByIdentifier(
  db: Db,
  identifier: string,
): Promise<DeviceRow | null> {
  const [device] = await db
    .select()
    .from(devices)
    .where(eq(devices.identifier, identifier))
    .limit(1);
  return device ?? null;
}

export const isHeldBy = (device: DeviceRow, actor: Pick<Actor, 'id'>): boolean =>
  device.status === 'WITH_TECHNICIAN' && device.holderId === actor.id;

/**
 * Hardware a service visit may work on without holding it: inventory itself says it is
 * fitted on the ticket's vehicle. What the ticket claims is never enough on its own.
 */
export function isInstalledOnVehicle(
  device: Pick<DeviceRow, 'status' | 'vehicleNumber'>,
  ticket: Pick<TicketRow, 'type' | 'vehicleNumber'>,
): boolean {
  return (
    ticket.type === 'SERVICE' &&
    device.status === 'INSTALLED' &&
    device.vehicleNumber === ticket.vehicleNumber
  );
}

/** The tracker a service ticket names as already on the vehicle, if inventory agrees it is there. */
export async function existingTrackerOf(db: Db, ticket: TicketRow): Promise<DeviceRow | null> {
  if (ticket.type !== 'SERVICE' || !ticket.existingDeviceIdentifier) return null;
  const device = await findDeviceByIdentifier(db, ticket.existingDeviceIdentifier);
  return device && isInstalledOnVehicle(device, ticket) ? device : null;
}

/** Ticket (other than `exceptTicketId`) that is still running and already uses this device. */
export async function activeTicketUsing(
  db: Db,
  deviceId: string,
  exceptTicketId?: number,
): Promise<number | null> {
  const [row] = await db
    .select({ ticketId: tickets.id })
    .from(ticketDevices)
    .innerJoin(tickets, eq(tickets.id, ticketDevices.ticketId))
    .where(
      and(
        eq(ticketDevices.deviceId, deviceId),
        notInArray(tickets.status, ['CLOSED', 'CANCELLED']),
        exceptTicketId === undefined ? undefined : ne(tickets.id, exceptTicketId),
      ),
    )
    .limit(1);
  return row?.ticketId ?? null;
}

export async function assertNotBoundElsewhere(
  db: Db,
  device: DeviceRow,
  ticketId: number,
): Promise<void> {
  const other = await activeTicketUsing(db, device.id, ticketId);
  if (other === null) return;
  throw new AppError(
    'DEVICE_UNAVAILABLE',
    `This device is already being used on ticket ${other}. Use another device.`,
  );
}

/** Read the device and hold its row until the transaction ends. */
async function lockDevice(tx: Db, deviceId: string): Promise<DeviceRow> {
  const [device] = await tx
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1)
    .for('update');
  if (!device) throw new AppError('DEVICE_NOT_FOUND', 'This device is no longer in inventory.');
  return device;
}

export interface Binding {
  ticketId: number;
  workflow: WorkflowKey;
  deviceId: string;
  /** The validator's own rule for who may fit this device, run again on the locked row. Throws. */
  assertMayFit: (device: DeviceRow) => void;
}

/**
 * Bind (or re-bind, on rework) the hardware a workflow fits on this ticket. Must run inside
 * the step's transaction: the device row is locked first, so two tickets binding the same
 * device queue up here and the second one sees the first one's binding. Holder and status
 * are checked again on the locked row, since the validator read them before the transaction.
 */
export async function bindDevice(tx: Ctx, binding: Binding): Promise<void> {
  const device = await lockDevice(tx.db, binding.deviceId);
  binding.assertMayFit(device);
  await assertNotBoundElsewhere(tx.db, device, binding.ticketId);
  await tx.db
    .insert(ticketDevices)
    .values({ ticketId: binding.ticketId, workflow: binding.workflow, deviceId: device.id })
    .onConflictDoUpdate({
      target: [ticketDevices.ticketId, ticketDevices.workflow],
      set: { deviceId: device.id },
    });
}

export async function boundDevices(
  db: Db,
  ticketId: number,
): Promise<Array<{ workflow: WorkflowKey; device: DeviceRow }>> {
  return db
    .select({ workflow: ticketDevices.workflow, device: devices })
    .from(ticketDevices)
    .innerJoin(devices, eq(devices.id, ticketDevices.deviceId))
    .where(eq(ticketDevices.ticketId, ticketId));
}

/** The tracker (or dashcam) bound by this ticket's IMEI step, if that step has been done. */
export async function boundTracker(db: Db, ticketId: number): Promise<DeviceRow | null> {
  const bound = await boundDevices(db, ticketId);
  return bound.find((b) => b.workflow !== FUEL_WORKFLOW)?.device ?? null;
}

export async function boundFuelSensor(db: Db, ticketId: number): Promise<DeviceRow | null> {
  const bound = await boundDevices(db, ticketId);
  return bound.find((b) => b.workflow === FUEL_WORKFLOW)?.device ?? null;
}

/**
 * Identifier whose telemetry belongs to this ticket: the tracker bound by the IMEI step,
 * or before that step on a service ticket, the device already on the vehicle.
 */
export async function trackerIdentifierOf(db: Db, ticket: TicketRow): Promise<string | null> {
  const tracker = (await boundTracker(db, ticket.id)) ?? (await existingTrackerOf(db, ticket));
  return tracker?.identifier ?? null;
}

export async function requireTrackerIdentifier(db: Db, ticket: TicketRow): Promise<string> {
  const identifier = await trackerIdentifierOf(db, ticket);
  if (identifier) return identifier;
  throw new AppError(
    'DEVICE_NOT_FOUND',
    'No GPS device is linked to this ticket yet. Complete the IMEI step first.',
  );
}

/** Live telemetry of the ticket's tracker, read through the gateway. */
export async function requireTrackerHealth(ctx: Ctx, ticket: TicketRow): Promise<DeviceHealth> {
  const identifier = await requireTrackerIdentifier(ctx.db, ticket);
  const health = await ctx.gateway.getHealth(identifier);
  if (health) return health;
  throw new AppError(
    'DEVICE_NOT_FOUND',
    `Device ${identifier} is not known to the tracking platform. Check the IMEI.`,
  );
}
