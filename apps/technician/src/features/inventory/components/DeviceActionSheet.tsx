import { DEVICE_TYPE_LABEL, type Device } from '@fsm/contract';
import { Button } from '@/components/ui/Button';
import { LabelValue } from '@/components/ui/Card';
import { Notice } from '@/components/ui/Notice';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, groupDigits } from '@/lib/format';
import { useReportFound, useReportLost } from '../queries';

interface DeviceActionSheetProps {
  /** The device whose actions are open, or null when the sheet is closed. */
  device: Device | null;
  onClose: () => void;
}

function Actions({ device, onClose }: { device: Device; onClose: () => void }) {
  const reportLost = useReportLost();
  const reportFound = useReportFound();
  const isLost = device.status === 'LOST';
  const action = isLost ? reportFound : reportLost;

  const run = () =>
    action.mutate(device.id, {
      onSuccess: () => {
        toast.success(isLost ? 'Device moved back to your inventory' : 'Device reported as lost');
        onClose();
      },
    });

  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-2.5">
        <LabelValue label="Identifier">
          <span className="id-text">{groupDigits(device.identifier)}</span>
        </LabelValue>
        <LabelValue label="Type">{DEVICE_TYPE_LABEL[device.type]}</LabelValue>
        <LabelValue label="SIM number">
          <span className="id-text">{device.simNumber ?? 'No SIM'}</span>
        </LabelValue>
        <LabelValue label="Last change">{formatDateTime(device.updatedAt)}</LabelValue>
      </dl>

      {action.isError && (
        <Notice tone="danger" role="alert" title="That did not go through">
          <p className="mt-0.5">{errorMessage(action.error)}</p>
        </Notice>
      )}

      {isLost ? (
        <Button
          size="lg"
          fullWidth
          data-testid="device-mark-found"
          loading={action.isPending}
          onClick={run}
        >
          Mark as found
        </Button>
      ) : (
        <>
          <p className="text-label text-muted">
            Report a device as lost if you can no longer find it. It moves to the Lost tab and
            cannot be fitted until you mark it found.
          </p>
          <Button
            variant="danger"
            size="lg"
            fullWidth
            data-testid="device-report-lost"
            loading={action.isPending}
            onClick={run}
          >
            Report as lost
          </Button>
        </>
      )}
    </div>
  );
}

export function DeviceActionSheet({ device, onClose }: DeviceActionSheetProps) {
  return (
    <Sheet open={device !== null} onClose={onClose} title="Device" testId="device-sheet">
      {device && <Actions key={device.id} device={device} onClose={onClose} />}
    </Sheet>
  );
}
