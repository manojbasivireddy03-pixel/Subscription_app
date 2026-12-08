import {
  ItemModelBody,
  DeviceType,
  GST_RATES,
  ITEM_KIND_LABEL,
  ItemKind,
  isSerialised,
  type ItemModel,
  ReceiveStockBody,
  StockOwnership,
  STOCK_OWNERSHIP_LABEL,
  TaxCodeKind,
  UpdateItemModelBody,
  DEVICE_TYPE_LABEL,
} from '@fsm/contract';
import clsx from 'clsx';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, zodFieldErrors } from '@/lib/forms';
import { formatInr } from '@/lib/format';
import {
  useCreateItemModel,
  useDeleteItemModel,
  useItemModels,
  useReceiveStock,
  useUpdateItemModel,
} from '../queries';

const GST_LABEL: Record<TaxCodeKind, string> = { HSN: 'Goods (HSN)', SAC: 'Service (SAC)' };
const MODEL_LABELS = {
  name: 'Item name',
  kind: 'Item type',
  deviceType: 'Device type',
  taxKind: 'Tax classification',
  taxCode: 'HSN / SAC code',
  gstRate: 'GST rate',
};
const RECEIVE_LABELS = {
  modelId: 'Item model',
  ownership: 'Ownership',
  supplier: 'Supplier',
  purchasePrice: 'Purchase price',
  sellingPrice: 'Selling price',
  taxKind: 'Tax classification',
  taxCode: 'HSN / SAC code',
  gstRate: 'GST rate',
  units: 'Device identifiers',
  quantity: 'Quantity received',
};

export function ItemModelDialog({
  model,
  initialKind = 'DEVICE',
  onClose,
  onSaved,
}: {
  model?: ItemModel;
  initialKind?: ItemKind;
  onClose: () => void;
  onSaved?: (saved: ItemModel) => void;
}) {
  const create = useCreateItemModel();
  const update = useUpdateItemModel();
  const editing = Boolean(model);
  const [name, setName] = useState(model?.name ?? '');
  const [kind, setKind] = useState<ItemKind>(model?.kind ?? initialKind);
  const [deviceType, setDeviceType] = useState<DeviceType>(model?.deviceType ?? 'AIS');
  const [taxKind, setTaxKind] = useState<TaxCodeKind>(model?.taxKind ?? 'HSN');
  const [taxCode, setTaxCode] = useState(model?.taxCode ?? '');
  const [gstRate, setGstRate] = useState(String(model?.gstRate ?? 18));
  const [errors, setErrors] = useState<FieldErrors>({});
  const pending = create.isPending || update.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = {
      name,
      ...(editing ? {} : { kind, ...(kind === 'DEVICE' ? { deviceType } : {}) }),
      taxKind,
      taxCode,
      gstRate: Number(gstRate),
    };
    if (model) {
      const parsed = UpdateItemModelBody.safeParse(body);
      if (!parsed.success) {
        setErrors(zodFieldErrors(parsed.error, body, MODEL_LABELS));
        return;
      }
      update.mutate(
        { id: model.id, body: parsed.data },
        {
          onSuccess: (saved) => {
            toast.success(`${saved.name} updated.`);
            onClose();
            onSaved?.(saved);
          },
          onError: (error) => setErrors(serverFieldErrors(error)),
        },
      );
      return;
    }

    const parsed = ItemModelBody.safeParse(body);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error, body, MODEL_LABELS));
      return;
    }
    create.mutate(parsed.data, {
      onSuccess: (saved) => {
        toast.success(`${saved.name} added to the item catalogue.`);
        onClose();
        onSaved?.(saved);
      },
      onError: (error) => setErrors(serverFieldErrors(error)),
    });
  };

  return (
    <Dialog
      title={editing ? 'Edit item model' : 'Add item model'}
      description={
        editing
          ? 'Update the catalogue name and the tax defaults used for future stock receipts.'
          : 'Create a reusable product entry before receiving it into stock.'
      }
      onClose={onClose}
      onSubmit={submit}
      testId="item-model-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={pending} data-testid="model-save">
            {editing ? 'Save changes' : 'Add model'}
          </Button>
        </>
      }
    >
      {(create.isError || update.isError) && Object.keys(errors).length === 0 ? (
        <Notice tone="danger" role="alert" className="mb-3">
          {errorMessage(create.error ?? update.error)}
        </Notice>
      ) : null}
      {Object.values(errors).length ? (
        <Notice tone="danger" role="alert" className="mb-3">
          <ul className="list-disc pl-5">
            {Object.values(errors).map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      <div className="space-y-4">
        <TextField
          label="Item name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          placeholder="e.g. AIS-140 4G tracker"
          maxLength={80}
          data-autofocus
        />
        {!editing ? (
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-ink-soft">Item type</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ItemKind.options.map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={kind === value}
                  onClick={() => setKind(value)}
                  className={clsx(
                    'h-10 rounded-control border px-3 text-sm font-semibold transition-colors',
                    kind === value
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-line bg-card text-ink-soft hover:text-ink',
                  )}
                >
                  {ITEM_KIND_LABEL[value]}
                </button>
              ))}
            </div>
            {errors.kind ? <p className="mt-1 text-[13px] text-danger">{errors.kind}</p> : null}
          </div>
        ) : (
          <p className="rounded-control bg-sunken px-3 py-2 text-[13px] text-ink-soft">
            Item type: <span className="font-semibold text-ink">{ITEM_KIND_LABEL[kind]}</span>
          </p>
        )}
        {!editing && kind === 'DEVICE' ? (
          <SelectField
            label="Device type"
            name="deviceType"
            value={deviceType}
            onChange={(event) => setDeviceType(DeviceType.parse(event.target.value))}
            error={errors.deviceType}
          >
            {DeviceType.options.map((value) => (
              <option value={value} key={value}>
                {DEVICE_TYPE_LABEL[value]}
              </option>
            ))}
          </SelectField>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Tax classification"
            value={taxKind}
            onChange={(event) => setTaxKind(TaxCodeKind.parse(event.target.value))}
          >
            {TaxCodeKind.options.map((value) => (
              <option key={value} value={value}>
                {GST_LABEL[value]}
              </option>
            ))}
          </SelectField>
          <TextField
            label={`${taxKind} code`}
            value={taxCode}
            onChange={(event) => setTaxCode(event.target.value)}
            error={errors.taxCode}
            placeholder={taxKind === 'HSN' ? 'e.g. 85269190' : 'e.g. 998313'}
            inputMode="numeric"
            maxLength={10}
            optional
          />
        </div>
        <SelectField
          label="GST rate"
          value={gstRate}
          onChange={(event) => setGstRate(event.target.value)}
          error={errors.gstRate}
        >
          {GST_RATES.map((rate) => (
            <option value={rate} key={rate}>
              {rate}% GST {rate === 18 ? '(Standard)' : ''}
            </option>
          ))}
        </SelectField>
        <p className="text-xs text-muted">
          {isSerialised(kind)
            ? 'Each device is tracked by its own IMEI or serial number.'
            : 'This item is tracked by quantity, not by individual serial number.'}
        </p>
      </div>
    </Dialog>
  );
}

interface DeviceRow {
  key: number;
  identifier: string;
  simNumber: string;
}
let unitKey = 1;
const newUnit = (): DeviceRow => ({ key: unitKey++, identifier: '', simNumber: '' });

export function ReceiveStockDialog({
  initialKind = 'DEVICE',
  initialModelId = '',
  onClose,
  onAddModel,
}: {
  initialKind?: ItemKind;
  initialModelId?: string;
  onClose: () => void;
  onAddModel: (kind: ItemKind) => void;
}) {
  const [kind, setKind] = useState<ItemKind>(initialKind);
  const [modelId, setModelId] = useState(initialModelId);
  const [ownership, setOwnership] = useState<StockOwnership>('COMPANY');
  const [supplier, setSupplier] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [taxKind, setTaxKind] = useState<TaxCodeKind>('HSN');
  const [taxCode, setTaxCode] = useState('');
  const [gstRate, setGstRate] = useState('18');
  const [quantity, setQuantity] = useState('1');
  const [units, setUnits] = useState<DeviceRow[]>(() => [newUnit()]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const models = useItemModels();
  const receive = useReceiveStock();
  const modelOptions = (models.data?.items ?? []).filter((model) => model.kind === kind);
  const selectedModel = modelOptions.find((model) => model.id === modelId);
  const counted = kind !== 'DEVICE';
  const unitCount = counted
    ? Math.max(0, Number.parseInt(quantity, 10) || 0)
    : units.filter((unit) => unit.identifier.trim()).length;

  useEffect(() => {
    if (!selectedModel) return;
    setTaxKind(selectedModel.taxKind);
    setTaxCode(selectedModel.taxCode ?? '');
    setGstRate(String(selectedModel.gstRate));
  }, [selectedModel]);

  const updateUnit = (key: number, patch: Partial<DeviceRow>) => {
    setUnits((current) => current.map((unit) => (unit.key === key ? { ...unit, ...patch } : unit)));
    setErrors({});
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = {
      modelId,
      ownership,
      supplier,
      purchasePrice,
      sellingPrice,
      taxKind,
      taxCode,
      gstRate: Number(gstRate),
      ...(counted
        ? { quantity }
        : {
            units: units
              .filter((unit) => unit.identifier.trim())
              .map((unit) => ({
                identifier: unit.identifier.trim().toUpperCase(),
                simNumber: unit.simNumber,
              })),
          }),
    };
    const parsed = ReceiveStockBody.safeParse(body);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error, body, RECEIVE_LABELS));
      return;
    }
    setErrors({});
    receive.mutate(parsed.data, {
      onSuccess: ({ quantity: received, receiptId }) => {
        toast.success(
          `${received} ${received === 1 ? 'unit' : 'units'} received into stock (receipt #${receiptId}).`,
        );
        onClose();
      },
      onError: (error) => setErrors(serverFieldErrors(error)),
    });
  };

  const subtotal = unitCount * (Number.parseInt(purchasePrice, 10) || 0);
  const gstAmount = Math.round((subtotal * (Number.parseInt(gstRate, 10) || 0)) / 100);
  const topError = Object.values(errors).length > 0;

  return (
    <Dialog
      title="Receive new stock"
      description="Record an item delivery, supplier and prices. Devices need an IMEI or serial number for each unit."
      size="lg"
      onClose={onClose}
      onSubmit={submit}
      testId="receive-stock-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={receive.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={receive.isPending}
            disabled={!models.data || modelOptions.length === 0}
            data-testid="receive-save"
          >
            Receive stock
          </Button>
        </>
      }
    >
      {receive.isError && !topError ? (
        <Notice tone="danger" role="alert" className="mb-3">
          {errorMessage(receive.error)}
        </Notice>
      ) : null}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1.6fr)_minmax(220px,0.8fr)]">
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-xs font-bold tracking-wide text-muted uppercase">Item type</p>
            <div
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              role="group"
              aria-label="Item type"
            >
              {ItemKind.options.map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={kind === value}
                  onClick={() => {
                    setKind(value);
                    setModelId('');
                    setErrors({});
                  }}
                  className={clsx(
                    'h-9 rounded-full border px-3 text-[13px] font-semibold transition-colors',
                    kind === value
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-line bg-card text-ink-soft hover:text-ink',
                  )}
                >
                  {ITEM_KIND_LABEL[value]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-end gap-2">
            <SelectField
              label="Item model"
              name="modelId"
              value={modelId}
              onChange={(event) => {
                setModelId(event.target.value);
                setErrors({});
              }}
              error={errors.modelId}
              wrapperClassName="flex-1"
              data-testid="receive-model"
            >
              <option value="">Select an item model</option>
              {modelOptions.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </SelectField>
            <Button size="sm" onClick={() => onAddModel(kind)} icon={<Plus size={14} />}>
              Add new
            </Button>
          </div>
          {models.isError ? (
            <ErrorState
              error={models.error}
              title="Could not load item models"
              onRetry={() => void models.refetch()}
              className="py-4"
            />
          ) : modelOptions.length === 0 ? (
            <p className="text-[13px] text-muted">
              No {ITEM_KIND_LABEL[kind].toLowerCase()} models yet. Add a model to continue.
            </p>
          ) : null}
          <SelectField
            label="Ownership"
            value={ownership}
            onChange={(event) => setOwnership(StockOwnership.parse(event.target.value))}
            error={errors.ownership}
          >
            {StockOwnership.options.map((value) => (
              <option value={value} key={value}>
                {STOCK_OWNERSHIP_LABEL[value]}
              </option>
            ))}
          </SelectField>
          {counted ? (
            <TextField
              label="Quantity received"
              name="quantity"
              type="number"
              min={1}
              max={100000}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              error={errors.quantity}
              hint="Enter the number of units delivered."
              data-testid="receive-quantity"
            />
          ) : (
            <div className="space-y-2.5">
              <div>
                <p className="text-[13px] font-semibold text-ink-soft">IMEI / serial numbers</p>
                <p className="mt-0.5 text-xs text-muted">
                  Enter one identifier for each device. SIM numbers are optional.
                </p>
              </div>
              {units.map((unit, index) => {
                const sentIndex = units
                  .slice(0, index)
                  .filter((previous) => previous.identifier.trim()).length;
                const errorIndex = unit.identifier.trim() ? sentIndex : -1;
                return (
                  <div className="flex items-start gap-2" key={unit.key}>
                    <TextField
                      label={`IMEI or serial number, device ${index + 1}`}
                      hideLabel
                      value={unit.identifier}
                      onChange={(event) =>
                        updateUnit(unit.key, { identifier: event.target.value.toUpperCase() })
                      }
                      error={errorIndex < 0 ? undefined : errors[`units.${errorIndex}.identifier`]}
                      placeholder={`Device ${index + 1} IMEI / serial number`}
                      wrapperClassName="flex-1"
                      codeLike
                      autoComplete="off"
                      spellCheck={false}
                      data-testid={`receive-identifier-${index}`}
                    />
                    <TextField
                      label={`SIM number, device ${index + 1}`}
                      hideLabel
                      value={unit.simNumber}
                      onChange={(event) => updateUnit(unit.key, { simNumber: event.target.value })}
                      error={errorIndex < 0 ? undefined : errors[`units.${errorIndex}.simNumber`]}
                      placeholder="SIM number (optional)"
                      wrapperClassName="flex-1"
                      codeLike
                      autoComplete="off"
                    />
                    <IconButton
                      label={`Remove device ${index + 1}`}
                      disabled={units.length === 1}
                      onClick={() =>
                        setUnits((current) => current.filter((item) => item.key !== unit.key))
                      }
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </IconButton>
                  </div>
                );
              })}
              {errors.units ? (
                <p className="flex items-center gap-1.5 text-[13px] text-danger">
                  <AlertCircle size={14} aria-hidden="true" /> {errors.units}
                </p>
              ) : null}
              <Button
                size="sm"
                onClick={() => setUnits((current) => [...current, newUnit()])}
                icon={<Plus size={14} />}
              >
                Add another device
              </Button>
            </div>
          )}
        </div>
        <aside className="space-y-3 rounded-card bg-sunken p-4">
          <TextField
            label="Supplier"
            value={supplier}
            onChange={(event) => setSupplier(event.target.value)}
            placeholder="Vendor / supplier name"
            maxLength={120}
            optional
          />
          <TextField
            label="Purchase price per unit (₹)"
            name="purchasePrice"
            type="number"
            min={0}
            step={1}
            value={purchasePrice}
            onChange={(event) => setPurchasePrice(event.target.value)}
            error={errors.purchasePrice}
            data-testid="purchase-price"
          />
          <TextField
            label="Selling price per unit (₹)"
            name="sellingPrice"
            type="number"
            min={0}
            step={1}
            value={sellingPrice}
            onChange={(event) => setSellingPrice(event.target.value)}
            error={errors.sellingPrice}
          />
          <div className="border-t border-line pt-3">
            <p className="mb-2 text-xs font-bold tracking-wide text-ink-soft uppercase">
              Tax classification
            </p>
            <SelectField
              label="Tax code type"
              value={taxKind}
              onChange={(event) => setTaxKind(TaxCodeKind.parse(event.target.value))}
            >
              {TaxCodeKind.options.map((value) => (
                <option key={value} value={value}>
                  {GST_LABEL[value]}
                </option>
              ))}
            </SelectField>
            <TextField
              label={`${taxKind} code`}
              value={taxCode}
              onChange={(event) => setTaxCode(event.target.value)}
              error={errors.taxCode}
              placeholder={taxKind === 'HSN' ? 'e.g. 85269190' : 'e.g. 998313'}
              inputMode="numeric"
              maxLength={10}
              optional
            />
            <SelectField
              label="GST rate"
              value={gstRate}
              onChange={(event) => setGstRate(event.target.value)}
              error={errors.gstRate}
            >
              {GST_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}% GST {rate === 18 ? '(Standard)' : ''}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="border-t border-line pt-3 text-[13px]">
            <p className="mb-2 text-xs font-bold tracking-wide text-ink-soft uppercase">
              Purchase summary
            </p>
            <div className="flex justify-between gap-2 text-muted">
              <span>
                {unitCount} {unitCount === 1 ? 'unit' : 'units'} ×{' '}
                {formatInr(Number(purchasePrice) || 0)}
              </span>
              <span>{formatInr(subtotal)}</span>
            </div>
            <div className="mt-1 flex justify-between gap-2 text-muted">
              <span>GST ({gstRate}%)</span>
              <span>{formatInr(gstAmount)}</span>
            </div>
            <div className="mt-2 flex justify-between border-t border-line pt-2 font-bold text-ink">
              <span>Estimated total</span>
              <span>{formatInr(subtotal + gstAmount)}</span>
            </div>
            <p className="mt-2 text-xs text-muted">
              Calculated from the purchase price before GST.
            </p>
          </div>
        </aside>
      </div>
    </Dialog>
  );
}

export function DeleteItemModelDialog({
  model,
  onClose,
}: {
  model: ItemModel;
  onClose: () => void;
}) {
  const remove = useDeleteItemModel();
  return (
    <ConfirmDialog
      title="Delete this item model?"
      description={`${model.name} can only be deleted if no stock has ever been received against it. Models with stock history are kept for your records.`}
      confirmLabel="Delete model"
      pending={remove.isPending}
      onClose={onClose}
      onConfirm={() =>
        remove.mutate(model.id, {
          onSuccess: () => {
            toast.success(`${model.name} removed from the catalogue.`);
            onClose();
          },
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    />
  );
}
