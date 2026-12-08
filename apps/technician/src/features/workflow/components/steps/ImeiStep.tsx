import { isValidImei, PLAN_ALLOWED_TRACKERS } from '@fsm/contract';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Notice } from '@/components/ui/Notice';
import { groupDigits } from '@/lib/format';
import { capturedValue, findStep } from '@/lib/ticket';
import { deviceProblem } from '../../deviceProblem';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { IdentifierField } from '../IdentifierField';
import { InventoryPicker } from '../InventoryPicker';
import { StepLayout } from '../StepLayout';

/** A label's barcode may carry more than the IMEI: take the first valid 15-digit run. */
function imeiFromScan(raw: string): string | null {
  for (const candidate of raw.match(/\d{15}/g) ?? []) {
    if (isValidImei(candidate)) return candidate;
  }
  return null;
}

export function ImeiStep(props: StepProps) {
  const { ticket, step } = props;
  const runner = useStepRunner(props, 'IMEI');
  const earlier = capturedValue(step, 'imei');
  const [imei, setImei] = useState(typeof earlier === 'string' ? earlier : '');

  const valid = isValidImei(imei);
  const problem = deviceProblem(runner.error, { plan: ticket.plan, kind: 'tracker' });

  // Service jobs: unless the device was replaced, the IMEI is the one already on the vehicle.
  const repairActions = capturedValue(findStep(ticket, 'SERVICE', 'REPAIR_CHECK'), 'actions');
  const replaced = Array.isArray(repairActions) && repairActions.includes('DEVICE_REPLACED');
  const existing = ticket.type === 'SERVICE' ? ticket.existingDeviceIdentifier : null;

  const change = (value: string) => {
    setImei(value);
    if (runner.error) runner.reset();
  };

  const fieldError =
    imei.length === 15 && !valid
      ? 'This number does not pass the IMEI check. Re-read the label and correct it.'
      : null;
  const fieldHint = valid ? (
    <span className="font-semibold text-success">Valid IMEI</span>
  ) : imei.length === 0 ? (
    '15 digits, printed on the device label'
  ) : (
    `${imei.length} of 15 digits`
  );

  return (
    <StepLayout
      {...props}
      hint={
        existing
          ? replaced
            ? 'You replaced the device. Scan or type the IMEI of the new one from your inventory.'
            : 'Confirm the IMEI of the device on this vehicle.'
          : undefined
      }
      error={problem ? null : runner.error}
      blockedReason="Enter a valid 15-digit IMEI"
      primary={{
        label: 'Confirm device',
        disabled: !valid,
        loading: runner.isPending,
        onClick: () => runner.run({ imei }),
      }}
    >
      <Card className="flex flex-col gap-4">
        <IdentifierField
          label="IMEI number"
          kind="imei"
          testId="imei-input"
          value={imei}
          onChange={change}
          valid={valid}
          hint={fieldHint}
          error={fieldError}
          acceptScan={imeiFromScan}
          scanTitle="Scan the IMEI barcode"
        />

        {problem && (
          <Notice tone="danger" role="alert" title={problem.title} testId="device-problem">
            <p className="mt-0.5">{problem.body}</p>
          </Notice>
        )}

        {existing && !replaced && (
          <div className="flex flex-col gap-2 rounded-control bg-surface p-3">
            <p className="text-label text-muted">Device already on this vehicle</p>
            <p className="id-text text-body font-bold text-ink">{groupDigits(existing)}</p>
            <Button
              variant="secondary"
              data-testid="imei-use-existing"
              disabled={imei === existing}
              onClick={() => change(existing)}
            >
              {imei === existing ? 'Selected' : 'Use this device'}
            </Button>
          </div>
        )}
      </Card>

      <Card>
        <InventoryPicker
          types={PLAN_ALLOWED_TRACKERS[ticket.plan]}
          selected={imei}
          onPick={change}
          ticketId={ticket.id}
          testIdPrefix="imei"
        />
      </Card>
    </StepLayout>
  );
}
