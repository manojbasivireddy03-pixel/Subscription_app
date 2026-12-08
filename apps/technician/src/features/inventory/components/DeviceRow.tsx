import { DEVICE_TYPE_LABEL, type Device } from '@fsm/contract';
import { EllipsisVertical } from 'lucide-react';
import { groupDigits } from '@/lib/format';

interface DeviceRowProps {
  device: Device;
  onOpen: (device: Device) => void;
}

/** One device: identifier, type and SIM. The whole row opens its actions. */
export function DeviceRow({ device, onOpen }: DeviceRowProps) {
  return (
    <button
      type="button"
      data-testid={`device-row-${device.identifier}`}
      data-type={device.type}
      aria-haspopup="dialog"
      onClick={() => onOpen(device)}
      className="flex min-h-16 w-full items-center gap-3 py-2.5 pr-1 pl-4 text-left active:bg-surface"
    >
      <span className="min-w-0 flex-1">
        <span className="id-text block truncate text-body font-bold text-ink">
          {groupDigits(device.identifier)}
        </span>
        <span className="block truncate text-label text-muted">
          {DEVICE_TYPE_LABEL[device.type]}
          {device.simNumber ? (
            <>
              {' · SIM '}
              <span className="id-text">{device.simNumber}</span>
            </>
          ) : (
            ' · No SIM'
          )}
          {device.ticketId !== null && ` · on ticket ${device.ticketId}`}
        </span>
      </span>
      <span className="flex size-12 shrink-0 items-center justify-center text-muted">
        <EllipsisVertical size={20} strokeWidth={2} aria-hidden="true" />
        <span className="sr-only">Device actions</span>
      </span>
    </button>
  );
}
