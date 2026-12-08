import {
  type Device,
  type DeviceList,
  type DeviceListQuery,
  DeviceType,
  type MyInventory,
  type MyInventoryQuery,
  normaliseVehicleNumber,
} from '@fsm/contract';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  like,
  or,
  type SQL,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { AppError, fieldError } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { likePattern, pageOffset } from '../../core/sql';
import type { Db } from '../../db/client';
import { type DeviceRow, devices, itemModels, users } from '../../db/schema';
import { notifyInventoryChanged } from '../realtime/notify';
import { activeTicketUsing, findDeviceByIdentifier, isHeldBy } from '../workflow/devices';
import { modelNameOf, toDevice } from './mapper';

type ListQuery = z.output<typeof DeviceListQuery>;
type MyQuery = z.output<typeof MyInventoryQuery>;

const deviceNotFound = () =>
  new AppError('DEVICE_NOT_FOUND', 'This device is not in inventory. Check the number.');
const notInMyInventory = () =>
  new AppError('DEVICE_NOT_IN_INVENTORY', 'This device is not in your inventory');
const unavailable = (message: string) => new AppError('DEVICE_UNAVAILABLE', message);

async function requireDevice(db: Db, deviceId: string): Promise<DeviceRow> {
  const [device] = isUuid(deviceId)
    ? await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1)
    : [];
  if (!device) throw deviceNotFound();
  return device;
}

async function assertNotOnActiveTicket(db: Db, device: DeviceRow): Promise<void> {
  const ticketId = await activeTicketUsing(db, device.id);
  if (ticketId !== null) {
    throw unavailable(`This device is in use on ticket ${ticketId}. Finish or cancel that first.`);
  }
}

function emptyTypeCounts(): Record<DeviceType, number> {
  return { AIS: 0, NON_AIS: 0, AIS_4G: 0, FUEL_SENSOR: 0, DASHCAM: 0, RELAY: 0 };
}

/** "My inventory" or "Lost", with the tab totals and the per-type counts for the filter chips. */
export async function listMyInventory(
  ctx: Ctx,
  actor: Actor,
  query: MyQuery,
): Promise<MyInventory> {
  const rows = await ctx.db
    .select({ device: devices, modelName: itemModels.name })
    .from(devices)
    .leftJoin(itemModels, eq(itemModels.id, devices.modelId))
    .where(
      and(eq(devices.holderId, actor.id), inArray(devices.status, ['WITH_TECHNICIAN', 'LOST'])),
    )
    .orderBy(asc(devices.type), asc(devices.identifier));
  const modelNames = new Map(rows.map((row) => [row.device.id, row.modelName]));
  const mine = rows.map((row) => row.device);

  const held = mine.filter((device) => device.status === 'WITH_TECHNICIAN');
  const lost = mine.filter((device) => device.status === 'LOST');
  const bucket = query.bucket === 'held' ? held : lost;
  const byType = emptyTypeCounts();
  for (const device of bucket) byType[device.type] += 1;

  return {
    items: bucket
      .filter((device) => !query.type || device.type === query.type)
      .map((device) => toDevice(device, actor.name, modelNames.get(device.id) ?? null)),
    totals: { held: held.length, lost: lost.length },
    byType,
  };
}

function whyUnavailable(device: DeviceRow): string {
  switch (device.status) {
    case 'WITH_TECHNICIAN':
      return 'Another technician already holds this device';
    case 'INSTALLED':
      return `This device is installed on ${device.vehicleNumber ?? 'a vehicle'}`;
    case 'LOST':
      return 'This device was reported lost. Move it back from the Lost tab if you found it.';
    case 'FAULTY':
      return 'This device is marked faulty and cannot be used';
    case 'IN_STOCK':
      return 'This device was just taken by someone else';
  }
}

/** "Add GPS": pull a scanned device out of warehouse stock into the technician's inventory. */
export async function claimDevice(ctx: Ctx, actor: Actor, identifier: string): Promise<Device> {
  // Conditional update, so two technicians scanning the same box cannot both get it.
  const [claimed] = await ctx.db
    .update(devices)
    .set({ status: 'WITH_TECHNICIAN', holderId: actor.id, updatedAt: ctx.clock.now() })
    .where(and(eq(devices.identifier, identifier), eq(devices.status, 'IN_STOCK')))
    .returning();
  if (claimed) {
    notifyInventoryChanged(ctx, actor.id);
    return toDevice(claimed, actor.name, await modelNameOf(ctx.db, claimed));
  }

  const device = await findDeviceByIdentifier(ctx.db, identifier);
  if (!device) throw deviceNotFound();
  if (isHeldBy(device, actor))
    return toDevice(device, actor.name, await modelNameOf(ctx.db, device));
  throw unavailable(whyUnavailable(device));
}

export async function reportLost(ctx: Ctx, actor: Actor, deviceId: string): Promise<Device> {
  const device = await requireDevice(ctx.db, deviceId);
  if (!isHeldBy(device, actor)) throw notInMyInventory();
  await assertNotOnActiveTicket(ctx.db, device);

  const [lost] = await ctx.db
    .update(devices)
    .set({ status: 'LOST', updatedAt: ctx.clock.now() })
    .where(and(eq(devices.id, device.id), eq(devices.status, 'WITH_TECHNICIAN')))
    .returning();
  if (!lost) throw notInMyInventory();
  notifyInventoryChanged(ctx, actor.id);
  return toDevice(lost, actor.name, await modelNameOf(ctx.db, lost));
}

export async function reportFound(ctx: Ctx, actor: Actor, deviceId: string): Promise<Device> {
  const device = await requireDevice(ctx.db, deviceId);
  if (device.holderId !== actor.id) throw notInMyInventory();
  if (device.status === 'WITH_TECHNICIAN') {
    return toDevice(device, actor.name, await modelNameOf(ctx.db, device));
  }
  if (device.status !== 'LOST') throw notInMyInventory();

  const [found] = await ctx.db
    .update(devices)
    .set({ status: 'WITH_TECHNICIAN', updatedAt: ctx.clock.now() })
    .where(and(eq(devices.id, device.id), eq(devices.status, 'LOST')))
    .returning();
  if (!found) throw notInMyInventory();
  notifyInventoryChanged(ctx, actor.id);
  return toDevice(found, actor.name, await modelNameOf(ctx.db, found));
}

function deviceSearch(q: string): SQL | undefined {
  const plate = normaliseVehicleNumber(q);
  return or(
    ilike(devices.identifier, likePattern(q)),
    like(devices.simNumber, likePattern(q)),
    plate ? like(devices.vehicleNumber, likePattern(plate)) : undefined,
  );
}

function deviceFilter(query: ListQuery): SQL | undefined {
  if (query.holderId && !isUuid(query.holderId)) {
    throw fieldError('holderId', 'Not a valid technician id');
  }
  return and(
    query.q ? deviceSearch(query.q) : undefined,
    query.type ? eq(devices.type, query.type) : undefined,
    query.status ? eq(devices.status, query.status) : undefined,
    query.holderId ? eq(devices.holderId, query.holderId) : undefined,
    query.modelId
      ? isUuid(query.modelId)
        ? eq(devices.modelId, query.modelId)
        : undefined
      : undefined,
    query.refurbished ? isNotNull(devices.refurbishedAt) : undefined,
  );
}

/** Device stock for the console, most recently changed first. */
export async function listDevices(ctx: Ctx, query: ListQuery): Promise<DeviceList> {
  const where = deviceFilter(query);
  const [totals] = await ctx.db.select({ total: count() }).from(devices).where(where);
  const rows = await ctx.db
    .select({ device: devices, holderName: users.name, modelName: itemModels.name })
    .from(devices)
    .leftJoin(users, eq(users.id, devices.holderId))
    .leftJoin(itemModels, eq(itemModels.id, devices.modelId))
    .where(where)
    .orderBy(desc(devices.updatedAt), asc(devices.identifier))
    .limit(query.pageSize)
    .offset(pageOffset(query));
  return {
    items: rows.map((row) => toDevice(row.device, row.holderName, row.modelName)),
    total: totals?.total ?? 0,
  };
}

async function requireTechnician(db: Db, technicianId: string) {
  const [technician] = isUuid(technicianId)
    ? await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(
          and(eq(users.id, technicianId), eq(users.role, 'TECHNICIAN'), eq(users.active, true)),
        )
        .limit(1)
    : [];
  if (!technician) throw fieldError('technicianId', 'Choose an active technician');
  return technician;
}

/** Issue a device to a technician, or return it to warehouse stock with `null`. */
export async function assignDevice(
  ctx: Ctx,
  deviceId: string,
  technicianId: string | null,
): Promise<Device> {
  return inTransaction(ctx, async (tx) => {
    const device = await requireDevice(tx.db, deviceId);
    if (device.status === 'INSTALLED') {
      throw unavailable(`This device is installed on ${device.vehicleNumber ?? 'a vehicle'}`);
    }
    await assertNotOnActiveTicket(tx.db, device);
    const technician = technicianId ? await requireTechnician(tx.db, technicianId) : null;

    const [moved] = await tx.db
      .update(devices)
      .set({
        status: technician ? 'WITH_TECHNICIAN' : 'IN_STOCK',
        holderId: technician?.id ?? null,
        ticketId: null,
        vehicleNumber: null,
        // A defective device coming back to stock has been repaired.
        ...(device.status === 'FAULTY' && !technician ? { refurbishedAt: tx.clock.now() } : {}),
        updatedAt: tx.clock.now(),
      })
      .where(eq(devices.id, device.id))
      .returning();
    if (!moved) throw deviceNotFound();

    notifyInventoryChanged(tx, device.holderId);
    if (technician?.id !== device.holderId) notifyInventoryChanged(tx, technician?.id);
    return toDevice(moved, technician?.name ?? null, await modelNameOf(tx.db, moved));
  });
}

/** Take a device out of use as defective. Returning it to stock later counts as refurbished. */
export async function markDefective(ctx: Ctx, deviceId: string): Promise<Device> {
  return inTransaction(ctx, async (tx) => {
    const device = await requireDevice(tx.db, deviceId);
    if (device.status === 'FAULTY') return toDevice(device, null, await modelNameOf(tx.db, device));
    if (device.status === 'INSTALLED') {
      throw unavailable(
        `This device is fitted on ${device.vehicleNumber ?? 'a vehicle'}. Raise a service job to replace it.`,
      );
    }
    await assertNotOnActiveTicket(tx.db, device);
    const [marked] = await tx.db
      .update(devices)
      .set({ status: 'FAULTY', holderId: null, updatedAt: tx.clock.now() })
      .where(eq(devices.id, device.id))
      .returning();
    if (!marked) throw deviceNotFound();
    notifyInventoryChanged(tx, device.holderId);
    return toDevice(marked, null, await modelNameOf(tx.db, marked));
  });
}
