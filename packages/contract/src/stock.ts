import { z } from 'zod';
import { Rupees } from './commerce';
import { DeviceType } from './enums';
import { DeviceIdentifier, IsoDateTime } from './validation';

/*
 * The warehouse catalogue and the stock that arrives against it.
 *
 * An item model is one product the company keeps ("AIS-140 4G tracker", "2-core wire").
 * Devices are tracked one by one by IMEI or serial number, so technicians can scan them and fit
 * them on jobs. SIM cards, accessories and other items are counted, not tracked one by one.
 * Each delivery that reaches the warehouse is a stock receipt (an inward entry) with its
 * supplier, prices and tax.
 */

/** What kind of thing an item model is. */
export const ItemKind = z.enum(['DEVICE', 'SIM', 'ACCESSORY', 'OTHER']);
export type ItemKind = z.infer<typeof ItemKind>;

export const ITEM_KIND_LABEL: Record<ItemKind, string> = {
  DEVICE: 'Device',
  SIM: 'SIM card',
  ACCESSORY: 'Accessory',
  OTHER: 'Other',
};

/** Devices carry an IMEI or serial number each; everything else is counted. */
export const isSerialised = (kind: ItemKind): boolean => kind === 'DEVICE';

/** HSN codes classify goods, SAC codes classify services, for GST. */
export const TaxCodeKind = z.enum(['HSN', 'SAC']);
export type TaxCodeKind = z.infer<typeof TaxCodeKind>;

export const GST_RATES = [0, 5, 12, 18, 28] as const;
export const GstRate = z.coerce
  .number()
  .int()
  .refine((v) => (GST_RATES as readonly number[]).includes(v), 'Choose a GST rate');

/** Whose stock a receipt is: bought by the company, or the customer's own hardware. */
export const StockOwnership = z.enum(['COMPANY', 'CUSTOMER']);
export type StockOwnership = z.infer<typeof StockOwnership>;

export const STOCK_OWNERSHIP_LABEL: Record<StockOwnership, string> = {
  COMPANY: 'Company stock',
  CUSTOMER: "Customer's own",
};

const OptionalTaxCode = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s/g, ''))
  .refine((v) => v === '' || /^\d{4,8}$/.test(v), 'Enter 4 to 8 digits')
  .transform((v) => v || null)
  .nullable()
  .optional();

/** Unit counts for one item model, or for the whole warehouse. */
export const StockCounts = z.object({
  /** Every unit ever received. */
  received: z.number().int(),
  /** In the warehouse, ready to issue. */
  inStock: z.number().int(),
  /** In a technician's van (devices), or handed out to one (counted items). */
  withTechnicians: z.number().int(),
  /** Fitted on a vehicle. Devices only. */
  installed: z.number().int(),
  /** Marked defective and not repaired yet. */
  defective: z.number().int(),
  /** Reported lost by a technician. Devices only. */
  lost: z.number().int(),
  /** Repaired after being defective and put back in stock, ever. */
  refurbished: z.number().int(),
});
export type StockCounts = z.infer<typeof StockCounts>;

export const ItemModel = z.object({
  id: z.string(),
  name: z.string(),
  kind: ItemKind,
  /** Devices: which hardware it is, which decides the jobs it can be fitted on. */
  deviceType: DeviceType.nullable(),
  /** Tax defaults the receive form starts from. */
  taxKind: TaxCodeKind,
  taxCode: z.string().nullable(),
  gstRate: z.number().int(),
  counts: StockCounts,
  /** Stock receipts recorded against it. */
  receipts: z.number().int(),
  createdAt: IsoDateTime,
});
export type ItemModel = z.infer<typeof ItemModel>;

export const ItemModelListQuery = z.object({
  /** Model name, or an IMEI, serial, SIM or vehicle number of one of its devices. */
  q: z.string().trim().optional(),
});
export type ItemModelListQuery = z.input<typeof ItemModelListQuery>;

export const ItemModelList = z.object({
  items: z.array(ItemModel),
  /** Warehouse-wide, whatever the search. */
  totals: StockCounts.extend({ receipts: z.number().int() }),
});
export type ItemModelList = z.infer<typeof ItemModelList>;

export const ItemModelBody = z
  .object({
    name: z.string().trim().min(2, 'Enter a name').max(80),
    kind: ItemKind,
    deviceType: DeviceType.nullable().optional(),
    taxKind: TaxCodeKind.default('HSN'),
    taxCode: OptionalTaxCode,
    gstRate: GstRate.default(18),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'DEVICE' && !v.deviceType) {
      ctx.addIssue({ code: 'custom', path: ['deviceType'], message: 'Choose the hardware type' });
    }
  })
  .transform((v) => ({ ...v, deviceType: v.kind === 'DEVICE' ? (v.deviceType ?? null) : null }));
export type ItemModelBody = z.input<typeof ItemModelBody>;

export const UpdateItemModelBody = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(80).optional(),
  taxKind: TaxCodeKind.optional(),
  taxCode: OptionalTaxCode,
  gstRate: GstRate.optional(),
});
export type UpdateItemModelBody = z.input<typeof UpdateItemModelBody>;

/* -------------------------------------------------------------------------- */
/* Receiving stock                                                            */
/* -------------------------------------------------------------------------- */

export const MAX_UNITS_PER_RECEIPT = 500;

export const ReceiveStockBody = z.object({
  modelId: z.string().min(1, 'Choose an item model'),
  ownership: StockOwnership.default('COMPANY'),
  supplier: z
    .string()
    .trim()
    .max(120)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  /** Per unit, before GST. */
  purchasePrice: Rupees.default(0),
  /** Per unit, before GST. */
  sellingPrice: Rupees.default(0),
  taxKind: TaxCodeKind.default('HSN'),
  taxCode: OptionalTaxCode,
  gstRate: GstRate.default(18),
  /** Devices: one line per unit. */
  units: z
    .array(
      z.object({
        identifier: DeviceIdentifier,
        simNumber: z
          .string()
          .trim()
          .max(24)
          .transform((v) => v || null)
          .nullable()
          .optional(),
      }),
    )
    .max(MAX_UNITS_PER_RECEIPT, `Up to ${MAX_UNITS_PER_RECEIPT} at a time`)
    .default([]),
  /** Counted items: how many arrived. */
  quantity: z.coerce.number().int().min(1, 'Enter how many arrived').max(100_000).optional(),
});
export type ReceiveStockBody = z.input<typeof ReceiveStockBody>;

export const StockReceipt = z.object({
  /** Shown as "Receipt #12". */
  id: z.number().int(),
  modelId: z.string(),
  modelName: z.string(),
  quantity: z.number().int(),
  ownership: StockOwnership,
  supplier: z.string().nullable(),
  purchasePrice: z.number().int(),
  sellingPrice: z.number().int(),
  taxKind: TaxCodeKind,
  taxCode: z.string().nullable(),
  gstRate: z.number().int(),
  receivedBy: z.string().nullable(),
  receivedAt: IsoDateTime,
});
export type StockReceipt = z.infer<typeof StockReceipt>;

export const StockReceiptList = z.object({ items: z.array(StockReceipt) });

/* -------------------------------------------------------------------------- */
/* Counted items                                                              */
/* -------------------------------------------------------------------------- */

/**
 * ISSUE        hand units from stock to a technician
 * DEFECTIVE    take units out of stock as defective
 * REFURBISHED  defective units repaired and back in stock
 */
export const StockMoveKind = z.enum(['ISSUE', 'DEFECTIVE', 'REFURBISHED']);
export type StockMoveKind = z.infer<typeof StockMoveKind>;

export const MoveStockBody = z
  .object({
    kind: StockMoveKind,
    quantity: z.coerce.number().int().min(1, 'Enter at least 1').max(100_000),
    technicianId: z.string().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'ISSUE' && !v.technicianId) {
      ctx.addIssue({ code: 'custom', path: ['technicianId'], message: 'Choose a technician' });
    }
  });
export type MoveStockBody = z.input<typeof MoveStockBody>;
