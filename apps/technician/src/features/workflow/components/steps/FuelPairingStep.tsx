import { CircleCheck, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Notice } from '@/components/ui/Notice';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatNumber, groupDigits } from '@/lib/format';
import { capturedValue, findStep } from '@/lib/ticket';
import { useDeviceHealth, usePairFuelSensor } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { HealthGate, Reading } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

export function FuelPairingStep(props: StepProps) {
  const { ticket } = props;
  const runner = useStepRunner(props, 'FUEL_PAIRING');
  const health = useDeviceHealth(ticket.id, { live: true });
  const pair = usePairFuelSensor(ticket.id);

  const fuel = health.data?.fuel ?? null;
  const paired = fuel?.paired === true;
  const hasReading = paired && fuel.raw !== null;
  const basicSerial = capturedValue(findStep(ticket, 'FUEL_SENSOR', 'FUEL_BASIC'), 'sensorSerial');
  const serial = fuel?.sensorSerial ?? (typeof basicSerial === 'string' ? basicSerial : null);

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason={
        paired ? 'Waiting for the first sensor reading' : 'Pair the sensor to get a reading'
      }
      primary={{
        label: 'Next',
        disabled: !hasReading,
        loading: runner.isPending,
        onClick: () => runner.run({}),
      }}
    >
      <HealthGate query={health}>
        {(data) => (
          <>
            <Card
              className="flex flex-col gap-4"
              data-testid="pairing-card"
              data-paired={String(paired)}
            >
              <dl className="grid grid-cols-2 gap-x-3">
                <Reading label="Fuel sensor" value={serial ?? 'No Data'} testId="pairing-serial" />
                <Reading
                  label="GPS device"
                  value={groupDigits(data.identifier)}
                  testId="pairing-tracker"
                />
              </dl>
              {paired && (
                <p
                  className="flex items-center gap-2 text-body font-bold text-success"
                  role="status"
                >
                  <CircleCheck size={20} strokeWidth={2} aria-hidden="true" />
                  Sensor paired with the GPS device
                </p>
              )}
              <Button
                variant={paired ? 'secondary' : 'primary'}
                size="lg"
                fullWidth
                data-testid="pair-device"
                loading={pair.isPending}
                onClick={() => {
                  runner.reset();
                  pair.mutate();
                }}
                icon={<Link2 size={20} strokeWidth={2} aria-hidden="true" />}
              >
                {paired ? 'Pair again' : 'Pair device'}
              </Button>
              {pair.isError && (
                <Notice tone="danger" role="alert" title="Pairing did not work" testId="pair-error">
                  <p className="mt-0.5">
                    {errorMessage(
                      pair.error,
                      'Check the sensor cable and that the GPS device is online, then try again.',
                    )}
                  </p>
                </Notice>
              )}
            </Card>

            <Card data-testid="pairing-reading">
              <dl className="grid grid-cols-2 gap-x-3">
                <div className="min-w-0">
                  <dt className="text-label text-muted">Sensor reading</dt>
                  <dd
                    className="id-text text-2xl font-extrabold text-ink"
                    data-testid="fuel-sensor-reading"
                  >
                    {hasReading && fuel.raw !== null ? formatNumber(fuel.raw) : 'No Data'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-label text-muted">Last updated on</dt>
                  <dd
                    className="id-text text-body font-bold text-ink"
                    data-testid="fuel-sensor-updated"
                  >
                    {paired && fuel.updatedAt ? formatDateTime(fuel.updatedAt) : 'No Data'}
                  </dd>
                </div>
              </dl>
            </Card>
          </>
        )}
      </HealthGate>
    </StepLayout>
  );
}
