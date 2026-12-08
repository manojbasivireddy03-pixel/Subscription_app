import type { Device } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { type DeviceRow, itemModels } from '../../db/schema';

export function toDevice(
  row: DeviceRow,
  holderName: string | null,
  modelName: string | null = null,
): Device {
  return {
    id: row.id,
    identifier: row.identifier,
    type: row.type,
    status: row.status,
    modelId: row.modelId,
    modelName,
    receiptId: row.receiptId,
    refurbished: row.refurbishedAt !== null,
    simNumber: row.simNumber,
    holderId: row.holderId,
    holderName,
    vehicleNumber: row.vehicleNumber,
    ticketId: row.ticketId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The catalogue name a single device was received against, for one-off responses. */
export async function modelNameOf(db: Db, row: DeviceRow): Promise<string | null> {
  if (!row.modelId) return null;
  const [model] = await db
    .select({ name: itemModels.name })
    .from(itemModels)
    .where(eq(itemModels.id, row.modelId))
    .limit(1);
  return model?.name ?? null;
}
