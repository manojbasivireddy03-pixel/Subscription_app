import { type DeviceHealth, EDITABLE_STATUSES, type SimulatorPatch } from '@fsm/contract';
import { and, eq, exists, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { type Actor, isStaff } from '../../core/auth';
import type { Ctx } from '../../core/context';
import { AppError, forbidden, notFound } from '../../core/errors';
import type { Db } from '../../db/client';
import { devices, ticketDevices, tickets } from '../../db/schema';
import type { SimulatorControls } from '../../gateway/types';

/** `off`, or a gateway that is not the simulator: for every caller the routes do not exist. */
function requireSimulator(ctx: Ctx): SimulatorControls {
  if (!ctx.simulator || ctx.config.simulatorControls === 'off') {
    throw notFound('The device simulator is not active on this server');
  }
  return ctx.simulator;
}

const unknownDevice = (identifier: string) =>
  new AppError(
    'DEVICE_NOT_FOUND',
    `${identifier} is not a tracker or dashcam in inventory, so it has no simulated state`,
  );

/** Identifiers are stored upper-case without spaces; accept them as people type them. */
const normalise = (identifier: string): string => identifier.replace(/\s/g, '').toUpperCase();

/**
 * Whether the device is the one a technician has in front of them: bound to, or already on
 * the vehicle of, a ticket assigned to them that they can still work on.
 */
async function isOnOwnOpenTicket(db: Db, actor: Actor, identifier: string): Promise<boolean> {
  const bound = db
    .select({ id: ticketDevices.deviceId })
    .from(ticketDevices)
    .innerJoin(devices, eq(devices.id, ticketDevices.deviceId))
    .where(and(eq(ticketDevices.ticketId, tickets.id), eq(devices.identifier, identifier)));
  const onVehicle = alias(devices, 'on_vehicle');
  const alreadyOnVehicle = db
    .select({ id: onVehicle.id })
    .from(onVehicle)
    .where(
      and(
        eq(onVehicle.identifier, identifier),
        eq(onVehicle.status, 'INSTALLED'),
        eq(onVehicle.vehicleNumber, tickets.vehicleNumber),
      ),
    );
  const [ticket] = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(
      and(
        eq(tickets.assigneeId, actor.id),
        inArray(tickets.status, [...EDITABLE_STATUSES]),
        or(
          exists(bound),
          and(
            eq(tickets.type, 'SERVICE'),
            eq(tickets.existingDeviceIdentifier, identifier),
            exists(alreadyOnVehicle),
          ),
        ),
      ),
    )
    .limit(1);
  return ticket !== undefined;
}

/**
 * `SIMULATOR_CONTROLS`: with `staff`, technicians are kept out; with `all`, staff may touch
 * any device and a technician only the tracker of a job they are working on. Decided before
 * the device is looked up, so a refusal says nothing about what is in inventory.
 */
async function assertMayControl(ctx: Ctx, actor: Actor, identifier: string): Promise<void> {
  if (isStaff(actor)) return;
  if (ctx.config.simulatorControls === 'staff') {
    throw forbidden('The device simulator is for office staff on this server');
  }
  if (await isOnOwnOpenTicket(ctx.db, actor, identifier)) return;
  throw forbidden('You can only simulate the device of a ticket you are working on');
}

export async function getSimulatedDevice(
  ctx: Ctx,
  actor: Actor,
  rawIdentifier: string,
): Promise<DeviceHealth> {
  requireSimulator(ctx);
  const identifier = normalise(rawIdentifier);
  await assertMayControl(ctx, actor, identifier);
  const health = await ctx.gateway.getHealth(identifier);
  if (!health) throw unknownDevice(rawIdentifier);
  return health;
}

/** Demo controls: flip ignition, power, GPS fix, fuel level, camera health... */
export async function patchSimulatedDevice(
  ctx: Ctx,
  actor: Actor,
  rawIdentifier: string,
  patch: SimulatorPatch,
): Promise<DeviceHealth> {
  const simulator = requireSimulator(ctx);
  const identifier = normalise(rawIdentifier);
  await assertMayControl(ctx, actor, identifier);
  const health = await simulator.patch(identifier, patch);
  if (!health) throw unknownDevice(rawIdentifier);
  return health;
}
