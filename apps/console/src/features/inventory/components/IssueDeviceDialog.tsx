import { type Device, DEVICE_TYPE_LABEL } from '@fsm/contract';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { useTechnicians } from '@/features/technicians/queries';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { useAssignDevice } from '../queries';

/** Move a device from warehouse stock into a technician's inventory. */
export function IssueDeviceDialog({ device, onClose }: { device: Device; onClose: () => void }) {
  const technicians = useTechnicians();
  const assign = useAssignDevice();
  const [technicianId, setTechnicianId] = useState('');
  const [error, setError] = useState<string>();
  const all = technicians.data ?? [];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!technicianId) {
      setError('Choose a technician');
      return;
    }
    assign.mutate(
      { deviceId: device.id, technicianId },
      {
        onSuccess: (updated) => {
          toast.success(
            `${updated.identifier} issued to ${updated.holderName ?? 'the technician'}.`,
          );
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      title="Issue device to a technician"
      description={`${DEVICE_TYPE_LABEL[device.type]} ${device.identifier}. It moves from warehouse stock into their inventory.`}
      onClose={onClose}
      onSubmit={submit}
      testId="issue-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={assign.isPending}>
            Keep in stock
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={assign.isPending}
            disabled={technicians.isPending || all.length === 0}
            data-testid="issue-confirm"
          >
            Issue device
          </Button>
        </>
      }
    >
      {technicians.isPending ? (
        <Skeleton className="h-10 w-full" />
      ) : technicians.isError ? (
        <ErrorState
          error={technicians.error}
          title="Could not load technicians"
          onRetry={() => void technicians.refetch()}
          className="py-4"
        />
      ) : all.length === 0 ? (
        <Notice tone="warning">There are no technicians on the roster yet. Add one first.</Notice>
      ) : (
        <div className="space-y-3">
          {assign.isError ? (
            <Notice tone="danger" role="alert">
              {errorMessage(assign.error)}
            </Notice>
          ) : null}
          <SelectField
            label="Technician"
            name="technicianId"
            value={technicianId}
            onChange={(event) => {
              setTechnicianId(event.target.value);
              setError(undefined);
            }}
            error={error}
            data-autofocus
            data-testid="issue-technician"
          >
            <option value="">Choose a technician</option>
            {all.map((technician) => (
              <option key={technician.id} value={technician.id}>
                {`${technician.name}${technician.city ? `, ${technician.city}` : ''} (holds ${plural(technician.devicesHeld, 'device')})`}
              </option>
            ))}
          </SelectField>
        </div>
      )}
    </Dialog>
  );
}
