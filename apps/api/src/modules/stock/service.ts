import {
  isSerialised,
  isValidImei,
  type ItemModel,
  type ItemModelBody,
  type ItemModelList,
  type ItemModelListQuery,
  type MoveStockBody,
  normaliseVehicleNumber,
  type ReceiveStockBody,
  type StockCounts,
  type StockReceipt,
  type UpdateItemModelBody,
} from '@fsm/contract';
import { and, count, desc, eq, ilike, inArray, isNotNull, like, or, sql, sum } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { AppError, fieldError } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { likePattern } from '../../core/sql';
import type { Db } from '../../db/client';
import {
  devices,
  type ItemModelRow,
  itemModels,
  stockMoves,
  stockReceipts,
  users,
} from '../../db/schema';
import { notifyInventoryChanged } from '../realtime/notify';

type NewModel = z.output<typeof ItemModelBody>;
type ModelPatch = z.output<typeof UpdateItemModelBody>;
type Receive = z.output<typeof ReceiveStockBody>;
type Move = z.output<typeof MoveStockBody>;
type ListQuery = z.output<typeof ItemModelListQuery>;

/** Trackers and dashcams are identified by IMEI; a serial number there could never be fitted. */
const NEEDS_IMEI = new Set(['AIS', 'NON_AIS', 'AIS_4G', 'DASHCAM']);

const modelNotFound = () => new AppError('NOT_FOUND', 'This item model does not exist');

const emptyCounts = (): StockCounts => ({
  received: 0,
  inStock: 0,
  withTechnicians: 0,
  installed: 0,
  defective: 0,
  lost: 0,
  refurbished: 0,
});

function addCounts(into: StockCounts, from: StockCounts): void {
  for (const key of Object.keys(from) as Array<keyof StockCounts>) into[key] += from[key];
}

/** Unit counts and receipt totals for the given models (all of them when `ids` is undefined). */
async function countsByModel(
  db: Db,
  ids?: string[],
): Promise<Map<string, { counts: StockCounts; receipts: number }>> {
  const out = new Map<string, { counts: StockCounts; receipts: number }>();
  const entry = (id: string) => {
    let e = out.get(id);
    if (!e) {
      e = { counts: emptyCounts(), receipts: 0 };
      out.set(id, e);
    }
    return e;
  };
  if (ids && ids.length === 0) return out;

  const deviceRows = await db
    .select({
      modelId: devices.modelId,
      status: devices.status,
      refurbished: sql<number>`count(${devices.refurbishedAt})::int`,
      n: count(),
    })
    .from(devices)
    .where(ids ? inArray(devices.modelId, ids) : isNotNull(devices.modelId))
    .groupBy(devices.modelId, devices.status);
  for (const row of deviceRows) {
    if (!row.modelId) continue;
    const c = entry(row.modelId).counts;
    c.received += row.n;
    c.refurbished += row.refurbished;
    if (row.status === 'IN_STOCK') c.inStock += row.n;
    if (row.status === 'WITH_TECHNICIAN') c.withTechnicians += row.n;
    if (row.status === 'INSTALLED') c.installed += row.n;
    if (row.status === 'FAULTY') c.defective += row.n;
    if (row.status === 'LOST') c.lost += row.n;
  }

  const receiptRows = await db
    .select({
      modelId: stockReceipts.modelId,
      kind: itemModels.kind,
      receipts: count(),
      quantity: sum(stockReceipts.quantity).mapWith(Number),
    })
    .from(stockReceipts)
    .innerJoin(itemModels, eq(itemModels.id, stockReceipts.modelId))
    .where(ids ? inArray(stockReceipts.modelId, ids) : undefined)
    .groupBy(stockReceipts.modelId, itemModels.kind);
  for (const row of receiptRows) {
    const e = entry(row.modelId);
    e.receipts += row.receipts;
    // Devices are counted one by one above; counted items only exist as receipt quantities.
    if (!isSerialised(row.kind)) {
      e.counts.received += row.quantity;
      e.counts.inStock += row.quantity;
    }
  }

  const moveRows = await db
    .select({
      modelId: stockMoves.modelId,
      kind: stockMoves.kind,
      quantity: sum(stockMoves.quantity).mapWith(Number),
    })
    .from(stockMoves)
    .where(ids ? inArray(stockMoves.modelId, ids) : undefined)
    .groupBy(stockMoves.modelId, stockMoves.kind);
  for (const row of moveRows) {
    const c = entry(row.modelId).counts;
    if (row.kind === 'ISSUE') {
      c.inStock -= row.quantity;
      c.withTechnicians += row.quantity;
    } else if (row.kind === 'DEFECTIVE') {
      c.inStock -= row.quantity;
      c.defective += row.quantity;
    } else {
      c.inStock += row.quantity;
      c.defective -= row.quantity;
      c.refurbished += row.quantity;
    }
  }
  return out;
}

function toItemModel(
  row: ItemModelRow,
  stats: { counts: StockCounts; receipts: number } | undefined,
): ItemModel {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    deviceType: row.deviceType,
    taxKind: row.taxKind,
    taxCode: row.taxCode,
    gstRate: row.gstRate,
    counts: stats?.counts ?? emptyCounts(),
    receipts: stats?.receipts ?? 0,
    createdAt: row.createdAt.toISOString(),
  };
}

async function requireModel(db: Db, id: string, lock = false): Promise<ItemModelRow> {
  if (!isUuid(id)) throw modelNotFound();
  const query = db.select().from(itemModels).where(eq(itemModels.id, id)).limit(1);
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw modelNotFound();
  return row;
}

async function loadModel(db: Db, row: ItemModelRow): Promise<ItemModel> {
  const stats = await countsByModel(db, [row.id]);
  return toItemModel(row, stats.get(row.id));
}

/** Models whose name matches, or that own a device with a matching IMEI, serial, SIM or plate. */
async function modelIdsMatching(db: Db, q: string): Promise<string[]> {
  const plate = normaliseVehicleNumber(q);
  const rows = await db
    .selectDistinct({ modelId: devices.modelId })
    .from(devices)
    .where(
      or(
        ilike(devices.identifier, likePattern(q)),
        like(devices.simNumber, likePattern(q)),
        plate ? like(devices.vehicleNumber, likePattern(plate)) : undefined,
      ),
    );
  return rows.flatMap((row) => (row.modelId ? [row.modelId] : []));
}

export async function listItemModels(ctx: Ctx, query: ListQuery): Promise<ItemModelList> {
  const q = query.q?.trim();
  const byDevice = q ? await modelIdsMatching(ctx.db, q) : [];
  const rows = await ctx.db
    .select()
    .from(itemModels)
    .where(
      q
        ? or(
            ilike(itemModels.name, likePattern(q)),
            byDevice.length ? inArray(itemModels.id, byDevice) : undefined,
          )
        : undefined,
    )
    .orderBy(itemModels.nameKey);

  const stats = await countsByModel(ctx.db);
  const totals = { ...emptyCounts(), receipts: 0 };
  for (const s of stats.values()) {
    addCounts(totals, s.counts);
    totals.receipts += s.receipts;
  }
  return { items: rows.map((row) => toItemModel(row, stats.get(row.id))), totals };
}

async function assertNameFree(db: Db, name: string, exceptId?: string): Promise<void> {
  const [clash] = await db
    .select({ id: itemModels.id })
    .from(itemModels)
    .where(eq(itemModels.nameKey, name.toLowerCase()))
    .limit(1);
  if (clash && clash.id !== exceptId) {
    throw fieldError('name', 'There is already an item model with this name');
  }
}

export async function createItemModel(ctx: Ctx, body: NewModel): Promise<ItemModel> {
  await assertNameFree(ctx.db, body.name);
  const [row] = await ctx.db
    .insert(itemModels)
    .values({
      name: body.name,
      nameKey: body.name.toLowerCase(),
      kind: body.kind,
      deviceType: body.deviceType,
      taxKind: body.taxKind,
      taxCode: body.taxCode ?? null,
      gstRate: body.gstRate,
      createdAt: ctx.clock.now(),
    })
    .onConflictDoNothing({ target: itemModels.nameKey })
    .returning();
  if (!row) throw fieldError('name', 'There is already an item model with this name');
  return toItemModel(row, undefined);
}

export async function updateItemModel(ctx: Ctx, id: string, body: ModelPatch): Promise<ItemModel> {
  const current = await requireModel(ctx.db, id);
  if (body.name) await assertNameFree(ctx.db, body.name, id);
  const [row] = await ctx.db
    .update(itemModels)
    .set({
      ...(body.name ? { name: body.name, nameKey: body.name.toLowerCase() } : {}),
      ...(body.taxKind ? { taxKind: body.taxKind } : {}),
      ...(body.taxCode !== undefined ? { taxCode: body.taxCode } : {}),
      ...(body.gstRate !== undefined ? { gstRate: body.gstRate } : {}),
    })
    .where(eq(itemModels.id, current.id))
    .returning();
  if (!row) throw modelNotFound();
  return loadModel(ctx.db, row);
}

/** Only a model that never received stock can go; otherwise its history would lose its name. */
export async function deleteItemModel(ctx: Ctx, id: string): Promise<{ ok: true }> {
  return inTransaction(ctx, async (tx) => {
    const model = await requireModel(tx.db, id, true);
    const [used] = await tx.db
      .select({ n: count() })
      .from(devices)
      .where(eq(devices.modelId, model.id));
    const [received] = await tx.db
      .select({ n: count() })
      .from(stockReceipts)
      .where(eq(stockReceipts.modelId, model.id));
    if ((used?.n ?? 0) > 0 || (received?.n ?? 0) > 0) {
      throw new AppError(
        'INVALID_STATE',
        'Stock was received against this model, so it stays in the catalogue for the records',
      );
    }
    await tx.db.delete(itemModels).where(eq(itemModels.id, model.id));
    return { ok: true as const };
  });
}

export async function listReceipts(ctx: Ctx, modelId: string): Promise<{ items: StockReceipt[] }> {
  const model = await requireModel(ctx.db, modelId);
  const rows = await ctx.db
    .select({ receipt: stockReceipts, receivedBy: users.name })
    .from(stockReceipts)
    .leftJoin(users, eq(users.id, stockReceipts.receivedBy))
    .where(eq(stockReceipts.modelId, model.id))
    .orderBy(desc(stockReceipts.id))
    .limit(100);
  return {
    items: rows.map(({ receipt, receivedBy }) => ({
      id: receipt.id,
      modelId: model.id,
      modelName: model.name,
      quantity: receipt.quantity,
      ownership: receipt.ownership,
      supplier: receipt.supplier,
      purchasePrice: receipt.purchasePrice,
      sellingPrice: receipt.sellingPrice,
      taxKind: receipt.taxKind,
      taxCode: receipt.taxCode,
      gstRate: receipt.gstRate,
      receivedBy,
      receivedAt: receipt.receivedAt.toISOString(),
    })),
  };
}

function assertUnits(model: ItemModelRow, units: Receive['units']): void {
  if (units.length === 0) {
    throw fieldError('units', 'Add at least one IMEI or serial number');
  }
  const seen = new Set<string>();
  units.forEach((unit, index) => {
    const field = `units.${index}.identifier`;
    if (model.deviceType && NEEDS_IMEI.has(model.deviceType) && !isValidImei(unit.identifier)) {
      throw fieldError(field, `${unit.identifier} is not a valid 15-digit IMEI`);
    }
    if (seen.has(unit.identifier)) throw fieldError(field, `${unit.identifier} is listed twice`);
    seen.add(unit.identifier);
  });
}

/** Record a delivery. Devices go into warehouse stock one by one; counted items by quantity. */
export async function receiveStock(
  ctx: Ctx,
  actor: Actor,
  body: Receive,
): Promise<{ receiptId: number; quantity: number }> {
  return inTransaction(ctx, async (tx) => {
    const model = await requireModel(tx.db, body.modelId);
    const serialised = isSerialised(model.kind);
    if (serialised) assertUnits(model, body.units);
    else if (!body.quantity) throw fieldError('quantity', 'Enter how many arrived');
    const quantity = serialised ? body.units.length : (body.quantity ?? 0);

    if (serialised) {
      const known = await tx.db
        .select({ identifier: devices.identifier })
        .from(devices)
        .where(
          inArray(
            devices.identifier,
            body.units.map((u) => u.identifier),
          ),
        );
      if (known.length > 0) {
        const list = known.map((k) => k.identifier);
        const index = body.units.findIndex((u) => u.identifier === list[0]);
        throw fieldError(
          `units.${index}.identifier`,
          known.length === 1
            ? `${list[0]} is already in inventory`
            : `${list.length} of these are already in inventory: ${list.slice(0, 5).join(', ')}${list.length > 5 ? '…' : ''}`,
        );
      }
    }

    const now = tx.clock.now();
    const [receipt] = await tx.db
      .insert(stockReceipts)
      .values({
        modelId: model.id,
        quantity,
        ownership: body.ownership,
        supplier: body.supplier ?? null,
        purchasePrice: body.purchasePrice,
        sellingPrice: body.sellingPrice,
        taxKind: body.taxKind,
        taxCode: body.taxCode ?? null,
        gstRate: body.gstRate,
        receivedBy: actor.id,
        receivedAt: now,
      })
      .returning({ id: stockReceipts.id });
    if (!receipt) throw new AppError('INTERNAL', 'Could not record the receipt');

    if (serialised && model.deviceType) {
      const deviceType = model.deviceType;
      await tx.db.insert(devices).values(
        body.units.map((unit) => ({
          identifier: unit.identifier,
          type: deviceType,
          status: 'IN_STOCK' as const,
          simNumber: unit.simNumber ?? null,
          modelId: model.id,
          receiptId: receipt.id,
          updatedAt: now,
        })),
      );
    }
    return { receiptId: receipt.id, quantity };
  });
}

async function requireActiveTechnician(db: Db, id: string | null | undefined): Promise<string> {
  const [technician] =
    id && isUuid(id)
      ? await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, id), eq(users.role, 'TECHNICIAN'), eq(users.active, true)))
          .limit(1)
      : [];
  if (!technician) throw fieldError('technicianId', 'Choose an active technician');
  return technician.id;
}

/** Counted items only: issue, mark defective, or put repaired units back in stock. */
export async function moveStock(
  ctx: Ctx,
  actor: Actor,
  modelId: string,
  body: Move,
): Promise<ItemModel> {
  return inTransaction(ctx, async (tx) => {
    // Lock the model so two moves cannot both take the last units.
    const model = await requireModel(tx.db, modelId, true);
    if (isSerialised(model.kind)) {
      throw new AppError(
        'INVALID_STATE',
        'Devices are moved one by one. Use the device list to issue or mark one defective.',
      );
    }
    const technicianId =
      body.kind === 'ISSUE' ? await requireActiveTechnician(tx.db, body.technicianId) : null;
    const current = (await countsByModel(tx.db, [model.id])).get(model.id)?.counts ?? emptyCounts();
    const available = body.kind === 'REFURBISHED' ? current.defective : current.inStock;
    if (body.quantity > available) {
      throw fieldError(
        'quantity',
        body.kind === 'REFURBISHED'
          ? `Only ${available} defective ${available === 1 ? 'unit is' : 'units are'} waiting for repair`
          : `Only ${available} ${available === 1 ? 'unit is' : 'units are'} in stock`,
      );
    }
    await tx.db.insert(stockMoves).values({
      modelId: model.id,
      kind: body.kind,
      quantity: body.quantity,
      technicianId,
      movedBy: actor.id,
      movedAt: tx.clock.now(),
    });
    if (technicianId) notifyInventoryChanged(tx, technicianId);
    return loadModel(tx.db, model);
  });
}
