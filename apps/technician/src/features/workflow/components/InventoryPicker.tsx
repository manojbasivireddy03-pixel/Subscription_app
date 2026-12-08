import { DEVICE_TYPE_LABEL, type DeviceType } from '@fsm/contract';
import clsx from 'clsx';
import { PackageOpen } from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { useMyInventory } from '@/features/inventory/queries';
import { errorMessage } from '@/lib/errors';
import { groupDigits } from '@/lib/format';

interface InventoryPickerProps {
  /** Only devices of these types are offered. */
  types: readonly DeviceType[];
  /** The identifier currently entered, to mark the matching row. */
  selected: string;
  onPick: (identifier: string) => void;
  /** Devices on another ticket are shown but flagged. */
  ticketId: number;
  testIdPrefix: string;
}

/** "Pick from my inventory": the technician's own stock, narrowed to what fits here. */
export function InventoryPicker({
  types,
  selected,
  onPick,
  ticketId,
  testIdPrefix,
}: InventoryPickerProps) {
  const inventory = useMyInventory('held');
  const typeNames = types.map((type) => DEVICE_TYPE_LABEL[type]).join(', ');

  return (
    <section data-testid={`${testIdPrefix}-inventory`}>
      <h3 className="text-label font-semibold text-ink-soft">Pick from my inventory</h3>
      <p className="text-label text-muted">Showing {typeNames} devices you hold</p>

      {inventory.isPending ? (
        <div role="status" aria-label="Loading your inventory" className="mt-2 flex flex-col gap-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : inventory.isError ? (
        <p role="alert" className="mt-2 rounded-control bg-danger-soft p-3 text-body text-ink">
          We could not load your inventory. {errorMessage(inventory.error)}
        </p>
      ) : (
        (() => {
          const devices = inventory.data.items.filter((device) => types.includes(device.type));
          if (devices.length === 0) {
            return (
              <div className="mt-2 flex items-center gap-3 rounded-control border border-dashed border-line p-3.5 text-body text-ink-soft">
                <PackageOpen
                  size={20}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="shrink-0 text-muted"
                />
                <p>
                  You hold no {typeNames} devices. Add one from the Inventory tab, then come back.
                </p>
              </div>
            );
          }
          return (
            <ul
              role="radiogroup"
              aria-label="Devices in my inventory"
              className="mt-2 flex flex-col gap-2"
            >
              {devices.map((device) => {
                const isSelected = device.identifier === selected;
                const elsewhere = device.ticketId !== null && device.ticketId !== ticketId;
                return (
                  <li key={device.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      data-testid={`${testIdPrefix}-pick-${device.identifier}`}
                      onClick={() => onPick(device.identifier)}
                      className={clsx(
                        'flex min-h-14 w-full items-center gap-3 rounded-control border px-3.5 py-2 text-left',
                        isSelected
                          ? 'border-brand-600 bg-brand-50'
                          : 'border-line bg-card active:bg-surface',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={clsx(
                          'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                          isSelected ? 'border-brand-600' : 'border-faint',
                        )}
                      >
                        {isSelected && <span className="size-2.5 rounded-full bg-brand-600" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="id-text block truncate text-body font-bold text-ink">
                          {groupDigits(device.identifier)}
                        </span>
                        <span className="block truncate text-label text-muted">
                          {DEVICE_TYPE_LABEL[device.type]}
                          {device.simNumber ? ` · SIM ${device.simNumber}` : ''}
                          {elsewhere ? ` · on ticket ${device.ticketId}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          );
        })()
      )}
    </section>
  );
}
