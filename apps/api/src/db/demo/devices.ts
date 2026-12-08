import { DeviceType, type ItemKind } from '@fsm/contract';
import type { Ctx } from '../../core/context';
import { devices, itemModels, stockMoves, stockReceipts } from '../schema';
import {
  demoIdentifier,
  demoSimNumber,
  FREE_PER_CHENNAI_TECHNICIAN,
  FREE_PER_OTHER_TECHNICIAN,
  IN_STOCK_PER_TYPE,
} from './catalogue';
import type { DemoPeople } from './people';

type Owner = 1 | 2 | 3 | 4;

/**
 * Hardware the seeded tickets fit, by technician (seed order) and catalogue number.
 * It starts in the technician's inventory like any other device; the story does the rest.
 */
export const JOB_KIT = {
  closedRelayInstall: { owner: 1, type: 'AIS', number: 150 },
  fuelInstallInProgress: { owner: 1, type: 'AIS', number: 151 },
  closedDashcamInstall: { owner: 1, type: 'DASHCAM', number: 150 },
  reworkInstall: { owner: 1, type: 'NON_AIS', number: 150 },
  reportedLost: { owner: 1, type: 'AIS', number: 190 },
  closedFuelInstallTracker: { owner: 2, type: 'AIS_4G', number: 250 },
  closedFuelInstallSensor: { owner: 2, type: 'FUEL_SENSOR', number: 250 },
  inReviewInstall: { owner: 2, type: 'AIS_4G', number: 251 },
  closedTodayInstall: { owner: 2, type: 'NON_AIS', number: 250 },
  inReviewReplacement: { owner: 2, type: 'AIS', number: 250 },
  oldInstallNowFaulty: { owner: 3, type: 'NON_AIS', number: 350 },
  closedBengaluruInstall: { owner: 4, type: 'NON_AIS', number: 450 },
} as const satisfies Record<string, { owner: Owner; type: DeviceType; number: number }>;

export type JobKitName = keyof typeof JOB_KIT;

export const kitIdentifier = (name: JobKitName): string =>
  demoIdentifier(JOB_KIT[name].type, JOB_KIT[name].number);

interface NewDevice {
  type: DeviceType;
  number: number;
  /** 0 is warehouse stock. */
  owner: 0 | Owner;
}

function freeDevices(): NewDevice[] {
  const list: NewDevice[] = [];
  for (const type of DeviceType.options) {
    for (let n = 1; n <= IN_STOCK_PER_TYPE; n += 1) list.push({ type, number: n, owner: 0 });
    for (const owner of [1, 2, 3, 4] as const) {
      const free = owner === 4 ? FREE_PER_OTHER_TECHNICIAN : FREE_PER_CHENNAI_TECHNICIAN;
      for (let n = 1; n <= free[type]; n += 1) list.push({ type, number: owner * 100 + n, owner });
    }
  }
  return list;
}

function holderOf(owner: 0 | Owner, people: DemoPeople): string | null {
  return owner === 0 ? null : (people.technicians[owner - 1]?.id ?? null);
}

/** Catalogue names and prices for each hardware type, per unit before GST. */
const DEVICE_MODELS: Record<
  DeviceType,
  { name: string; buy: number; sell: number; supplier: string }
> = {
  AIS: { name: 'AIS-140 tracker', buy: 2400, sell: 4500, supplier: 'Volty IoT Pvt Ltd' },
  NON_AIS: { name: 'GPS tracker (non-AIS)', buy: 1500, sell: 2999, supplier: 'Volty IoT Pvt Ltd' },
  AIS_4G: { name: 'AIS-140 4G tracker', buy: 3100, sell: 5500, supplier: 'Volty IoT Pvt Ltd' },
  FUEL_SENSOR: {
    name: 'Capacitive fuel sensor',
    buy: 4200,
    sell: 7500,
    supplier: 'Fuelsense Systems',
  },
  DASHCAM: { name: 'AI dual-channel dashcam', buy: 6800, sell: 11500, supplier: 'Roadeye Tech' },
  RELAY: { name: 'Immobiliser relay', buy: 180, sell: 450, supplier: 'Sparkline Components' },
};

/** Counted items: received, some issued to the first technician, some found defective. */
const COUNTED_MODELS: Array<{
  name: string;
  kind: ItemKind;
  received: number;
  issued: number;
  defective: number;
  buy: number;
  sell: number;
  taxCode: string;
}> = [
  {
    name: 'Data SIM card (M2M)',
    kind: 'SIM',
    received: 60,
    issued: 12,
    defective: 2,
    buy: 90,
    sell: 250,
    taxCode: '85235210',
  },
  {
    name: '2-core wire (per metre)',
    kind: 'ACCESSORY',
    received: 300,
    issued: 80,
    defective: 0,
    buy: 12,
    sell: 25,
    taxCode: '85444999',
  },
  {
    name: 'Tracker mounting kit',
    kind: 'ACCESSORY',
    received: 40,
    issued: 10,
    defective: 3,
    buy: 60,
    sell: 150,
    taxCode: '73181500',
  },
  {
    name: 'Waterproof junction box',
    kind: 'OTHER',
    received: 0,
    issued: 0,
    defective: 0,
    buy: 0,
    sell: 0,
    taxCode: '',
  },
];

export async function seedDevices(ctx: Ctx, people: DemoPeople): Promise<number> {
  const updatedAt = ctx.clock.now();
  const all: NewDevice[] = [...freeDevices(), ...Object.values(JOB_KIT)];

  // One catalogue entry and one delivery per hardware type covers every seeded device.
  const receiptOf = new Map<DeviceType, { modelId: string; receiptId: number }>();
  for (const type of DeviceType.options) {
    const info = DEVICE_MODELS[type];
    const [model] = await ctx.db
      .insert(itemModels)
      .values({
        name: info.name,
        nameKey: info.name.toLowerCase(),
        kind: 'DEVICE',
        deviceType: type,
        taxKind: 'HSN',
        taxCode: '85269190',
        gstRate: 18,
        createdAt: updatedAt,
      })
      .returning({ id: itemModels.id });
    if (!model) continue;
    const [receipt] = await ctx.db
      .insert(stockReceipts)
      .values({
        modelId: model.id,
        quantity: all.filter((d) => d.type === type).length,
        ownership: 'COMPANY',
        supplier: info.supplier,
        purchasePrice: info.buy,
        sellingPrice: info.sell,
        taxKind: 'HSN',
        taxCode: '85269190',
        gstRate: 18,
        receivedBy: people.admin.id,
        receivedAt: updatedAt,
      })
      .returning({ id: stockReceipts.id });
    if (receipt) receiptOf.set(type, { modelId: model.id, receiptId: receipt.id });
  }

  for (const item of COUNTED_MODELS) {
    const [model] = await ctx.db
      .insert(itemModels)
      .values({
        name: item.name,
        nameKey: item.name.toLowerCase(),
        kind: item.kind,
        taxKind: 'HSN',
        taxCode: item.taxCode || null,
        gstRate: 18,
        createdAt: updatedAt,
      })
      .returning({ id: itemModels.id });
    if (!model || item.received === 0) continue;
    await ctx.db.insert(stockReceipts).values({
      modelId: model.id,
      quantity: item.received,
      ownership: 'COMPANY',
      supplier: 'Sparkline Components',
      purchasePrice: item.buy,
      sellingPrice: item.sell,
      taxKind: 'HSN',
      taxCode: item.taxCode || null,
      gstRate: 18,
      receivedBy: people.admin.id,
      receivedAt: updatedAt,
    });
    const moves = [
      {
        kind: 'ISSUE' as const,
        quantity: item.issued,
        technicianId: people.technicians[0]?.id ?? null,
      },
      { kind: 'DEFECTIVE' as const, quantity: item.defective, technicianId: null },
    ].filter((m) => m.quantity > 0);
    if (moves.length > 0) {
      await ctx.db
        .insert(stockMoves)
        .values(
          moves.map((m) => ({
            ...m,
            modelId: model.id,
            movedBy: people.admin.id,
            movedAt: updatedAt,
          })),
        );
    }
  }

  await ctx.db.insert(devices).values(
    all.map(({ type, number, owner }) => ({
      identifier: demoIdentifier(type, number),
      type,
      modelId: receiptOf.get(type)?.modelId ?? null,
      receiptId: receiptOf.get(type)?.receiptId ?? null,
      simNumber: demoSimNumber(type, number),
      status: owner === 0 ? ('IN_STOCK' as const) : ('WITH_TECHNICIAN' as const),
      holderId: holderOf(owner, people),
      updatedAt,
    })),
  );
  return all.length;
}
