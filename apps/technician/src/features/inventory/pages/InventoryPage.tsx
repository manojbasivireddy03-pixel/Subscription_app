import { DEVICE_TYPE_LABEL, DeviceType, type Device } from '@fsm/contract';
import { PackageOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import { Chip } from '@/components/ui/Chip';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';
import { AddDeviceSheet } from '../components/AddDeviceSheet';
import { DeviceActionSheet } from '../components/DeviceActionSheet';
import { DeviceRow } from '../components/DeviceRow';
import { useMyInventory, type InventoryBucket } from '../queries';

function countLabel(count: number | undefined): string {
  return count === undefined ? '' : ` (${count})`;
}

export function InventoryPage() {
  const [bucket, setBucket] = useState<InventoryBucket>('held');
  const [type, setType] = useState<DeviceType | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Both buckets are small and unpaginated: loading both makes the tab switch instant.
  const held = useMyInventory('held');
  const lost = useMyInventory('lost');
  const active = bucket === 'held' ? held : lost;
  const totals = active.data?.totals ?? held.data?.totals ?? lost.data?.totals;

  const items = active.data?.items ?? [];
  const visible = type ? items.filter((device) => device.type === type) : items;
  // Look the open device up in fresh data so the sheet never shows a stale status.
  const selected: Device | null =
    [...(held.data?.items ?? []), ...(lost.data?.items ?? [])].find((d) => d.id === selectedId) ??
    null;

  return (
    <div className="flex flex-1 flex-col" data-testid="inventory-page">
      <h1 className="px-4 pt-4 text-xl font-bold text-ink">GPS inventory</h1>

      <div className="mt-1 px-4">
        <Tabs
          label="Inventory group"
          value={bucket}
          onChange={setBucket}
          items={[
            {
              value: 'held',
              label: `My inventory${countLabel(totals?.held)}`,
              testId: 'inventory-tab-held',
            },
            {
              value: 'lost',
              label: `Lost${countLabel(totals?.lost)}`,
              testId: 'inventory-tab-lost',
            },
          ]}
        />
      </div>

      <div
        role="group"
        aria-label="Filter by device type"
        className="scrollbar-none flex gap-2 overflow-x-auto px-4 py-1.5"
      >
        <Chip
          selected={type === null}
          onClick={() => setType(null)}
          count={active.data ? active.data.items.length : undefined}
          testId="inventory-chip-ALL"
        >
          All
        </Chip>
        {DeviceType.options.map((option) => (
          <Chip
            key={option}
            selected={type === option}
            onClick={() => setType(option)}
            count={active.data ? (active.data.byType[option] ?? 0) : undefined}
            testId={`inventory-chip-${option}`}
          >
            {DEVICE_TYPE_LABEL[option]}
          </Chip>
        ))}
      </div>

      <div className="flex flex-1 flex-col px-4 pb-24">
        {active.isPending ? (
          <div
            role="status"
            aria-label="Loading devices"
            className="flex flex-col gap-4 rounded-card bg-card p-4 shadow-card"
          >
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex flex-col gap-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-32" />
              </div>
            ))}
          </div>
        ) : active.isError ? (
          <ErrorState
            error={active.error}
            what="your inventory"
            onRetry={() => void active.refetch()}
            retrying={active.isFetching}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            testId="inventory-empty"
            icon={<PackageOpen size={24} strokeWidth={2} />}
            text="No GPS in this group"
          />
        ) : (
          <ul
            className="divide-y divide-line overflow-hidden rounded-card bg-card shadow-card"
            data-testid="inventory-list"
          >
            {visible.map((device) => (
              <li key={device.id}>
                <DeviceRow device={device} onOpen={(d) => setSelectedId(d.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Floats above the bottom navigation, inside the phone column. */}
      <div className="pointer-events-none sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 -mt-16 flex justify-end px-4">
        <button
          type="button"
          data-testid="inventory-add"
          onClick={() => setAdding(true)}
          className="pointer-events-auto flex min-h-14 items-center gap-2 rounded-full bg-brand-600 pr-5 pl-4 text-base font-bold text-white shadow-raised active:bg-brand-700"
        >
          <Plus size={22} strokeWidth={2.5} aria-hidden="true" />
          Add GPS
        </button>
      </div>

      <AddDeviceSheet open={adding} onClose={() => setAdding(false)} />
      <DeviceActionSheet device={selected} onClose={() => setSelectedId(null)} />
    </div>
  );
}
