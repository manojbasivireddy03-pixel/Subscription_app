import {
  type Device,
  DEVICE_TYPE_LABEL,
  DeviceStatus,
  DeviceType,
  formatAgo,
  isSerialised,
  ITEM_KIND_LABEL,
  type ItemKind,
  type ItemModel,
} from '@fsm/contract';
import clsx from 'clsx';
import {
  AlertTriangle,
  Boxes,
  Box,
  PackagePlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  Undo2,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { Page } from '@/components/ui/Page';
import { Pagination } from '@/components/ui/Pagination';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import {
  rowClass,
  SkeletonRows,
  Table,
  TableCard,
  TableMessage,
  Td,
  Th,
} from '@/components/ui/Table';
import { toast } from '@/components/ui/Toast';
import { routes } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { DEVICE_STATUS_LABEL } from '@/lib/labels';
import { useCan } from '@/lib/permissions';
import type { DeviceListFilters } from '@/lib/queryKeys';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { type UrlPatch, useUrlParams } from '@/lib/useUrlParams';
import { IssueDeviceDialog } from '../components/IssueDeviceDialog';
import {
  DeleteItemModelDialog,
  ItemModelDialog,
  ReceiveStockDialog,
} from '../components/StockDialogs';
import { useAssignDevice, useDevices, useItemModels } from '../queries';

const PAGE_SIZE = 25;

/** What returning to stock means depends on where the device is now. */
function returnCopy(device: Device): { description: string; cancelLabel: string } {
  const name = `${DEVICE_TYPE_LABEL[device.type]} ${device.identifier}`;
  switch (device.status) {
    case 'LOST':
      return {
        description: `${name} was reported lost${device.holderName ? ` by ${device.holderName}` : ''}. Do this only if it has turned up at the warehouse.`,
        cancelLabel: 'Leave as lost',
      };
    case 'FAULTY':
      return {
        description: `${name} was pulled from a vehicle as faulty. Do this only if it has been repaired and tested.`,
        cancelLabel: 'Leave as faulty',
      };
    default:
      return {
        description: `${name} leaves ${device.holderName ?? 'the technician'}'s inventory and goes back to the warehouse. They can no longer fit it on a job.`,
        cancelLabel: 'Leave with technician',
      };
  }
}

function ReturnToStockDialog({ device, onClose }: { device: Device; onClose: () => void }) {
  const assign = useAssignDevice();
  const copy = returnCopy(device);
  return (
    <ConfirmDialog
      title="Return this device to stock?"
      description={copy.description}
      confirmLabel="Return to stock"
      cancelLabel={copy.cancelLabel}
      pending={assign.isPending}
      onClose={onClose}
      confirmTestId="return-confirm"
      onConfirm={() =>
        assign.mutate(
          { deviceId: device.id, technicianId: null },
          {
            onSuccess: (updated) => {
              toast.success(`${updated.identifier} returned to stock.`);
              onClose();
            },
            onError: (error) => {
              toast.error(errorMessage(error));
              onClose();
            },
          },
        )
      }
    />
  );
}

export function InventoryPage() {
  useDocumentTitle('Inventory');
  const { params, update, clear: clearUrl } = useUrlParams();
  const canAdd = useCan(routes.stock.models);
  const canAssign = useCan(routes.devices.assign);
  const [tab, setTab] = useState<'items' | 'catalog' | 'devices'>('items');
  const [itemStatus, setItemStatus] = useState<
    'ALL' | 'IN_STOCK' | 'ASSIGNED' | 'DEFECTIVE' | 'REFURBISHED' | 'OUT_OF_STOCK'
  >('ALL');

  const type = DeviceType.safeParse(params.get('type')).data;
  const status = DeviceStatus.safeParse(params.get('status')).data;
  const q = params.get('q') ?? '';
  const pageParam = Number(params.get('page'));
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;

  const [search, setSearch] = useState(q);
  const debouncedSearch = useDebouncedValue(search, 300);
  const [dialog, setDialog] = useState<
    | { kind: 'receive'; modelId?: string; initialKind?: ItemKind }
    | { kind: 'model'; model?: ItemModel; initialKind?: ItemKind; receiveAfterSave?: boolean }
    | { kind: 'issue'; device: Device }
    | { kind: 'return'; device: Device }
    | { kind: 'delete-model'; model: ItemModel }
    | null
  >(null);

  /** Any filter change other than paging starts again from the first page. */
  const setFilter = (patch: UrlPatch) => update({ page: undefined, ...patch });

  useEffect(() => {
    if (debouncedSearch !== q && debouncedSearch === search) {
      update({ q: debouncedSearch, page: undefined });
    }
  }, [debouncedSearch, q, search, update]);

  const filters: DeviceListFilters = {
    ...(q.trim() ? { q: q.trim() } : {}),
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    page,
    pageSize: PAGE_SIZE,
  };
  const devices = useDevices(filters);
  const models = useItemModels(q.trim() || undefined);
  const items = devices.data?.items ?? [];
  const filtered = q !== '' || type !== undefined || status !== undefined;
  const columns = canAssign ? 8 : 7;

  const clear = () => {
    setSearch('');
    clearUrl();
    setItemStatus('ALL');
  };

  const modelItems = models.data?.items ?? [];
  const visibleModels = modelItems.filter((model) => {
    const counts = model.counts;
    switch (itemStatus) {
      case 'IN_STOCK':
        return counts.inStock > 0;
      case 'ASSIGNED':
        return counts.withTechnicians + counts.installed > 0;
      case 'DEFECTIVE':
        return counts.defective > 0;
      case 'REFURBISHED':
        return counts.refurbished > 0;
      case 'OUT_OF_STOCK':
        return counts.received > 0 && counts.inStock === 0;
      default:
        return true;
    }
  });
  const totals = models.data?.totals;

  return (
    <Page
      testId="inventory-page"
      title="Inventory management"
      description="Track stock on hand, manage item models, and record new deliveries."
      actions={
        canAdd ? (
          <Button
            variant="primary"
            onClick={() => setDialog({ kind: 'receive' })}
            icon={<PackagePlus size={16} strokeWidth={2} aria-hidden="true" />}
            data-testid="receive-stock"
          >
            Receive new stock
          </Button>
        ) : null
      }
      toolbar={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2" role="tablist" aria-label="Inventory views">
            {(
              [
                ['items', 'Inventory items'],
                ['catalog', 'Item models catalog'],
                ['devices', 'Tracked device records'],
              ] as const
            ).map(([value, label]) => (
              <button
                type="button"
                key={value}
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                data-testid={`inventory-tab-${value}`}
                className={clsx(
                  'inline-flex h-10 items-center rounded-control border px-4 text-sm font-semibold transition-colors',
                  tab === value
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-line bg-card text-ink-soft hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <TextField
              label={
                tab === 'catalog'
                  ? 'Search item models'
                  : tab === 'devices'
                    ? 'Search tracked devices'
                    : 'Search inventory'
              }
              hideLabel
              type="search"
              placeholder={
                tab === 'catalog'
                  ? 'Search item models...'
                  : tab === 'devices'
                    ? 'IMEI, serial or vehicle number...'
                    : 'Search by item, IMEI, SIM or vehicle...'
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
              wrapperClassName="w-72"
              data-testid="inventory-search"
            />
            {tab === 'catalog' && canAdd ? (
              <Button
                variant="primary"
                onClick={() => setDialog({ kind: 'model' })}
                icon={<Plus size={16} aria-hidden="true" />}
                data-testid="add-item-model"
              >
                Add model
              </Button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Total units received"
          value={totals?.received}
          detail={`${totals?.receipts ?? 0} stock receipts`}
          icon={Box}
          tone="blue"
        />
        <SummaryCard
          label="Available in stock"
          value={totals?.inStock}
          detail="Ready to issue or use"
          icon={Boxes}
          tone="green"
        />
        <SummaryCard
          label="Defective units"
          value={totals?.defective}
          detail="Marked faulty or awaiting repair"
          icon={AlertTriangle}
          tone="red"
        />
        <SummaryCard
          label="Refurbished units"
          value={totals?.refurbished}
          detail="Repaired and returned to stock"
          icon={RotateCcw}
          tone="amber"
        />
      </div>

      {tab === 'catalog' ? (
        <section className="rounded-card border border-line bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="font-bold text-ink">Item models catalog</h2>
              <p className="mt-0.5 text-[13px] text-muted">
                Product types used for stock receipts and inventory tracking.
              </p>
            </div>
            <p className="text-[13px] text-muted">
              {models.data
                ? `${modelItems.length} ${modelItems.length === 1 ? 'model' : 'models'}`
                : ''}
            </p>
          </div>
          {models.isPending ? (
            <div className="p-5">
              <SkeletonRows columns={5} rows={5} />
            </div>
          ) : models.isError ? (
            <div className="p-5">
              <ErrorState
                error={models.error}
                title="Could not load item models"
                onRetry={() => void models.refetch()}
              />
            </div>
          ) : modelItems.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title={q ? 'No item models match your search' : 'No item models yet'}
              description="Add a model for each product before recording a delivery."
              action={
                canAdd && !q ? (
                  <Button variant="primary" onClick={() => setDialog({ kind: 'model' })}>
                    Add item model
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <Table
                aria-label="Item models"
                className="min-w-[760px]"
                data-testid="item-models-table"
              >
                <thead>
                  <tr>
                    <Th>Item name</Th>
                    <Th>Category / type</Th>
                    <Th>Tracking</Th>
                    <Th>Units in stock</Th>
                    <Th align="right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {modelItems.map((model) => (
                    <tr key={model.id} className={rowClass()} data-testid={`model-row-${model.id}`}>
                      <Td className="font-semibold text-ink">{model.name}</Td>
                      <Td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="neutral">{ITEM_KIND_LABEL[model.kind]}</Badge>
                          {model.deviceType ? (
                            <span className="text-[13px] text-muted">
                              {DEVICE_TYPE_LABEL[model.deviceType]}
                            </span>
                          ) : null}
                        </div>
                      </Td>
                      <Td>
                        <Badge tone={isSerialised(model.kind) ? 'info' : 'neutral'}>
                          {isSerialised(model.kind) ? 'IMEI / serial number' : 'Quantity'}
                        </Badge>
                      </Td>
                      <Td>
                        <div className="font-semibold tabular-nums text-ink">
                          {model.counts.inStock} in stock
                        </div>
                        <div className="mt-0.5 text-xs text-muted">
                          {model.counts.received} received · {model.receipts}{' '}
                          {model.receipts === 1 ? 'receipt' : 'receipts'}
                        </div>
                      </Td>
                      <Td align="right">
                        {canAdd ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              onClick={() => setDialog({ kind: 'model', model })}
                              icon={<Pencil size={14} aria-hidden="true" />}
                              data-testid={`model-edit-${model.id}`}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => setDialog({ kind: 'delete-model', model })}
                              variant="danger-outline"
                              data-testid={`model-delete-${model.id}`}
                            >
                              Delete
                            </Button>
                          </div>
                        ) : null}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-4">
          <div
            className={clsx(
              'rounded-card border border-line bg-card shadow-card',
              tab !== 'items' && 'hidden',
            )}
          >
            <div className="border-b border-line px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-ink">Inventory items</h2>
                <p className="text-[13px] text-muted">
                  {models.isPending
                    ? 'Loading item models…'
                    : `${visibleModels.length} item models`}
                </p>
              </div>
              <div
                className="mt-3 flex flex-wrap gap-2"
                role="group"
                aria-label="Filter inventory items"
              >
                {(
                  [
                    ['ALL', 'All'],
                    ['IN_STOCK', 'In stock'],
                    ['ASSIGNED', 'Assigned'],
                    ['DEFECTIVE', 'Defective'],
                    ['REFURBISHED', 'Refurbished'],
                    ['OUT_OF_STOCK', 'Out of stock'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={itemStatus === value}
                    onClick={() => setItemStatus(value)}
                    className={clsx(
                      'h-8 rounded-full border px-3 text-[13px] font-semibold transition-colors',
                      itemStatus === value
                        ? 'border-brand-500 bg-brand-50 text-brand-700'
                        : 'border-line bg-card text-ink-soft hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {models.isPending ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2].map((row) => (
                  <Skeleton key={row} className="h-16 rounded-control" />
                ))}
              </div>
            ) : models.isError ? (
              <div className="p-5">
                <ErrorState
                  error={models.error}
                  title="Could not load inventory"
                  onRetry={() => void models.refetch()}
                />
              </div>
            ) : visibleModels.length === 0 ? (
              <EmptyState
                icon={SearchX}
                title={q ? 'No inventory matches your search' : 'No items in this view'}
                description={
                  q
                    ? 'Try another item name, IMEI, SIM number or vehicle number.'
                    : 'Choose another stock status or receive new items into inventory.'
                }
                action={
                  canAdd && !q ? (
                    <Button variant="primary" onClick={() => setDialog({ kind: 'receive' })}>
                      Receive new stock
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="space-y-2 p-3">
                {visibleModels.map((model) => (
                  <article
                    key={model.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line px-4 py-3"
                    data-testid={`inventory-model-${model.id}`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line bg-sunken text-brand-600">
                        <Boxes size={17} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate font-semibold text-ink">{model.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge tone="neutral">{ITEM_KIND_LABEL[model.kind]}</Badge>
                          <span className="text-xs text-muted">
                            {model.counts.received} {model.counts.received === 1 ? 'unit' : 'units'}{' '}
                            received
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge tone="success">{model.counts.inStock} in stock</Badge>
                      {model.counts.withTechnicians + model.counts.installed > 0 ? (
                        <Badge tone="info">
                          {model.counts.withTechnicians + model.counts.installed} assigned
                        </Badge>
                      ) : null}
                      {model.counts.defective > 0 ? (
                        <Badge tone="warning">{model.counts.defective} defective</Badge>
                      ) : null}
                      {model.counts.refurbished > 0 ? (
                        <Badge tone="neutral">{model.counts.refurbished} refurbished</Badge>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          <div
            className={clsx(
              'rounded-card border border-line bg-card shadow-card',
              tab !== 'devices' && 'hidden',
            )}
          >
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-4 py-3">
              <div>
                <h2 className="font-bold text-ink">Tracked device records</h2>
                <p className="mt-0.5 text-[13px] text-muted">
                  Search individual devices and manage their assignment or return to stock.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <SelectField
                  label="Device type"
                  hideLabel
                  value={type ?? ''}
                  onChange={(event) => setFilter({ type: event.target.value })}
                  wrapperClassName="w-40"
                  data-testid="inventory-filter-type"
                >
                  <option value="">All device types</option>
                  {DeviceType.options.map((option) => (
                    <option key={option} value={option}>
                      {DEVICE_TYPE_LABEL[option]}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="Device status"
                  hideLabel
                  value={status ?? ''}
                  onChange={(event) => setFilter({ status: event.target.value })}
                  wrapperClassName="w-44"
                  data-testid="inventory-filter-status"
                >
                  <option value="">All device statuses</option>
                  {DeviceStatus.options.map((option) => (
                    <option key={option} value={option}>
                      {DEVICE_STATUS_LABEL[option].label}
                    </option>
                  ))}
                </SelectField>
                {filtered ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={clear}
                    icon={<X size={14} aria-hidden="true" />}
                    data-testid="inventory-clear"
                  >
                    Clear filters
                  </Button>
                ) : null}
              </div>
            </div>
            <TableCard
              footer={
                devices.data ? (
                  <Pagination
                    page={page}
                    pageSize={PAGE_SIZE}
                    total={devices.data.total}
                    onPageChange={(next) => update({ page: next > 1 ? String(next) : undefined })}
                    noun="devices"
                  />
                ) : undefined
              }
            >
              <Table
                aria-label="Devices"
                aria-busy={devices.isFetching}
                className="min-w-[900px]"
                data-testid="inventory-table"
              >
                <thead>
                  <tr>
                    <Th>Identifier</Th>
                    <Th>Type</Th>
                    <Th>Status</Th>
                    <Th>Held by</Th>
                    <Th>Vehicle</Th>
                    <Th>SIM number</Th>
                    <Th>Updated</Th>
                    {canAssign ? (
                      <Th align="right">
                        <span className="sr-only">Actions</span>
                      </Th>
                    ) : null}
                  </tr>
                </thead>
                <tbody
                  className={
                    devices.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined
                  }
                >
                  {devices.isPending ? (
                    <SkeletonRows columns={columns} rows={10} />
                  ) : devices.isError ? (
                    <TableMessage columns={columns}>
                      <ErrorState
                        error={devices.error}
                        title="Could not load devices"
                        onRetry={() => void devices.refetch()}
                      />
                    </TableMessage>
                  ) : items.length === 0 ? (
                    <TableMessage columns={columns}>
                      {filtered ? (
                        <EmptyState
                          icon={SearchX}
                          title="No devices match these filters"
                          description="Check the identifier, or widen the filters."
                          action={<Button onClick={clear}>Clear filters</Button>}
                        />
                      ) : (
                        <EmptyState
                          icon={Boxes}
                          title="No devices in inventory yet"
                          description="Add trackers, sensors, relays and dashcams as they arrive at the warehouse."
                          action={
                            canAdd ? (
                              <Button
                                variant="primary"
                                onClick={() => setDialog({ kind: 'receive' })}
                              >
                                Receive new stock
                              </Button>
                            ) : undefined
                          }
                        />
                      )}
                    </TableMessage>
                  ) : (
                    items.map((device) => {
                      const deviceStatus = DEVICE_STATUS_LABEL[device.status];
                      return (
                        <tr
                          key={device.id}
                          className={rowClass()}
                          data-testid={`device-row-${device.identifier}`}
                          data-status={device.status}
                        >
                          <Td className="code-like font-semibold whitespace-nowrap text-ink">
                            {device.identifier}
                          </Td>
                          <Td className="whitespace-nowrap text-ink-soft">
                            {DEVICE_TYPE_LABEL[device.type]}
                          </Td>
                          <Td>
                            <Badge tone={deviceStatus.tone}>{deviceStatus.label}</Badge>
                          </Td>
                          <Td className="max-w-44 truncate text-ink-soft">
                            {device.holderName ?? <span className="text-muted">Nobody</span>}
                          </Td>
                          <Td className="code-like whitespace-nowrap text-ink-soft">
                            {device.vehicleNumber ? (
                              device.ticketId ? (
                                <Link
                                  to={`/tickets/${device.ticketId}`}
                                  className="font-semibold text-brand-600 hover:underline"
                                  title={`Open ticket ${device.ticketId}`}
                                >
                                  {device.vehicleNumber}
                                </Link>
                              ) : (
                                device.vehicleNumber
                              )
                            ) : (
                              <span className="text-muted">Not fitted</span>
                            )}
                          </Td>
                          <Td className="code-like whitespace-nowrap text-ink-soft">
                            {device.simNumber ?? <span className="text-muted">None</span>}
                          </Td>
                          <Td className="whitespace-nowrap text-ink-soft tabular-nums">
                            {formatAgo(device.updatedAt)}
                          </Td>
                          {canAssign ? (
                            <Td align="right" className="whitespace-nowrap">
                              {device.status === 'IN_STOCK' ? (
                                <Button
                                  size="sm"
                                  onClick={() => setDialog({ kind: 'issue', device })}
                                  icon={<UserCheck size={14} strokeWidth={2} aria-hidden="true" />}
                                  data-testid={`device-issue-${device.identifier}`}
                                >
                                  Issue
                                </Button>
                              ) : device.status !== 'INSTALLED' ? (
                                <Button
                                  size="sm"
                                  onClick={() => setDialog({ kind: 'return', device })}
                                  icon={<Undo2 size={14} strokeWidth={2} aria-hidden="true" />}
                                  data-testid={`device-return-${device.identifier}`}
                                >
                                  Return to stock
                                </Button>
                              ) : null}
                            </Td>
                          ) : null}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </Table>
            </TableCard>
          </div>
        </section>
      )}

      {dialog?.kind === 'receive' ? (
        <ReceiveStockDialog
          initialKind={dialog.initialKind}
          initialModelId={dialog.modelId}
          onClose={() => setDialog(null)}
          onAddModel={(kind) =>
            setDialog({ kind: 'model', initialKind: kind, receiveAfterSave: true })
          }
        />
      ) : null}
      {dialog?.kind === 'model' ? (
        <ItemModelDialog
          model={dialog.model}
          initialKind={dialog.initialKind}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            if (dialog.receiveAfterSave) {
              setDialog({ kind: 'receive', initialKind: saved.kind, modelId: saved.id });
            }
          }}
        />
      ) : null}
      {dialog?.kind === 'delete-model' ? (
        <DeleteItemModelDialog model={dialog.model} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'issue' ? (
        <IssueDeviceDialog device={dialog.device} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'return' ? (
        <ReturnToStockDialog device={dialog.device} onClose={() => setDialog(null)} />
      ) : null}
    </Page>
  );
}

function SummaryCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number | undefined;
  detail: string;
  icon: typeof Box;
  tone: 'blue' | 'green' | 'red' | 'amber';
}) {
  const styles = {
    blue: 'border-brand-200 bg-brand-50 text-brand-700',
    green: 'border-success/20 bg-success-soft text-success',
    red: 'border-danger/20 bg-danger-soft text-danger',
    amber: 'border-warning/25 bg-warning-soft text-warning',
  }[tone];
  return (
    <article className={clsx('rounded-card border px-4 py-3 shadow-card', styles)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold">{label}</p>
        <Icon size={16} aria-hidden="true" />
      </div>
      <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
        {value === undefined ? '—' : value}
      </p>
      <p className="mt-0.5 text-xs opacity-80">{detail}</p>
    </article>
  );
}
