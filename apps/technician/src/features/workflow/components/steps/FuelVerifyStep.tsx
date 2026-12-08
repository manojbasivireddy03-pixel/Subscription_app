import { formatAgo } from '@fsm/contract';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { CheckRow } from '@/components/ui/Toggles';
import { formatNumber } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useDeviceHealth } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { HealthGate } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

export function FuelVerifyStep(props: StepProps) {
  const { ticket } = props;
  const runner = useStepRunner(props, 'FUEL_VERIFY');
  const health = useDeviceHealth(ticket.id, { live: true });
  const now = useNow(10_000);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason="Confirm the level matches the gauge"
      primary={{
        label: 'Confirm fuel level',
        disabled: !confirmed,
        loading: runner.isPending,
        onClick: () => runner.run({ confirmed: true }),
      }}
    >
      <HealthGate query={health}>
        {(data) => {
          const litres = data.fuel?.litres ?? null;
          const capacity = data.fuel?.capacityLitres ?? null;
          const percent =
            litres !== null && capacity
              ? Math.min(100, Math.max(0, (litres / capacity) * 100))
              : null;
          return (
            <Card
              className="flex flex-col items-center gap-3 py-6 text-center"
              data-testid="fuel-level"
            >
              <p className="text-label font-semibold tracking-wide text-muted uppercase">
                Fuel level reported
              </p>
              {litres === null ? (
                <p
                  className="id-text text-4xl font-extrabold text-danger"
                  data-testid="fuel-level-value"
                >
                  No Data
                </p>
              ) : (
                <p className="id-text text-ink" data-testid="fuel-level-value">
                  <span className="text-5xl font-extrabold">{formatNumber(litres)}</span>
                  <span className="text-2xl font-bold text-muted">
                    {capacity === null ? ' L' : ` / ${formatNumber(capacity)} L`}
                  </span>
                </p>
              )}
              {percent !== null && (
                <div
                  role="img"
                  aria-label={`Tank about ${Math.round(percent)} percent full`}
                  className="h-3 w-full max-w-64 overflow-hidden rounded-full bg-sunken"
                >
                  <div
                    className="h-full rounded-full bg-brand-600"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              )}
              <p className="text-label text-muted">
                Last updated{' '}
                <span className="font-semibold text-ink-soft">
                  {formatAgo(data.fuel?.updatedAt, now)}
                </span>
              </p>
            </Card>
          );
        }}
      </HealthGate>

      <CheckRow checked={confirmed} onChange={setConfirmed} testId="fuel-verify-confirm">
        This matches the vehicle’s fuel gauge or dipstick
      </CheckRow>
    </StepLayout>
  );
}
