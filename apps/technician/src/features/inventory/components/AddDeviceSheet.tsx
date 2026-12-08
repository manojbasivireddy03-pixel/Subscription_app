import { DEVICE_TYPE_LABEL, DeviceIdentifier, isValidImei } from '@fsm/contract';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/toast';
import { IdentifierField } from '@/features/workflow/components/IdentifierField';
import { errorMessage, isApiError } from '@/lib/errors';
import { useClaimDevice } from '../queries';

function identifierFromScan(raw: string): string | null {
  for (const candidate of raw.match(/\d{15}/g) ?? []) {
    if (isValidImei(candidate)) return candidate;
  }
  const parsed = DeviceIdentifier.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function claimProblem(error: unknown): string {
  if (isApiError(error, 'DEVICE_NOT_FOUND')) {
    return 'We could not find this device in stock. Check the number against the label.';
  }
  if (isApiError(error, 'DEVICE_UNAVAILABLE')) {
    return 'This device cannot be added. It is held by another technician, already installed or reported lost.';
  }
  return errorMessage(error, 'The device was not added. Try again.');
}

function AddDeviceForm({ onClose }: { onClose: () => void }) {
  const claim = useClaimDevice();
  const [identifier, setIdentifier] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    const parsed = DeviceIdentifier.safeParse(identifier);
    if (!parsed.success) {
      setProblem('Enter the 15-digit IMEI, or the serial number printed on the device.');
      return;
    }
    setProblem(null);
    claim.mutate(parsed.data, {
      onSuccess: (device) => {
        const added = device as { type?: keyof typeof DEVICE_TYPE_LABEL } | undefined;
        toast.success(
          added?.type
            ? `${DEVICE_TYPE_LABEL[added.type]} device added to your inventory`
            : 'Device added to your inventory',
        );
        onClose();
      },
      onError: (error) => setProblem(claimProblem(error)),
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p className="text-body text-ink-soft">
        Scan or type the IMEI or serial number of a device from warehouse stock to move it into your
        inventory.
      </p>
      <IdentifierField
        label="IMEI or serial number"
        kind="any"
        testId="add-device-input"
        value={identifier}
        onChange={(value) => {
          setIdentifier(value);
          setProblem(null);
        }}
        error={problem}
        acceptScan={identifierFromScan}
        scanTitle="Scan the device label"
      />
      <Button
        type="submit"
        size="lg"
        fullWidth
        data-testid="add-device-submit"
        disabled={identifier.trim() === ''}
        loading={claim.isPending}
      >
        Add to my inventory
      </Button>
    </form>
  );
}

export function AddDeviceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add GPS" testId="add-device-sheet">
      {open && <AddDeviceForm onClose={onClose} />}
    </Sheet>
  );
}
