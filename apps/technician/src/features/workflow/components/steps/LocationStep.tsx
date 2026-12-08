import { formatAgo, haversineMetres, RULES } from '@fsm/contract';
import clsx from 'clsx';
import { LocateFixed, MapPin, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Spinner';
import { formatCoords, formatDistance } from '@/lib/format';
import { getPhonePosition, type PositionResult } from '@/lib/geo';
import { useNow } from '@/lib/hooks';
import { useDeviceHealth } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { Checklist } from '../Checklist';
import { HealthGate } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

const NO_POSITION_COPY: Record<Extract<PositionResult, { ok: false }>['reason'], string> = {
  denied:
    'Location permission is off for this app, so the check will use the device’s own GPS fix only.',
  unavailable:
    'We could not get your phone’s position, so the check will use the device’s own GPS fix only.',
  unsupported:
    'This phone cannot share its position, so the check will use the device’s own GPS fix only.',
};

export function LocationStep(props: StepProps) {
  const { ticket } = props;
  const runner = useStepRunner(props, 'LOCATION');
  const health = useDeviceHealth(ticket.id, { live: true });
  const now = useNow(10_000);
  /** null while the phone is still working out where it is. */
  const [phone, setPhone] = useState<PositionResult | null>(null);

  const locate = useCallback(() => {
    setPhone(null);
    void getPhonePosition().then(setPhone);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getPhonePosition().then((result) => {
      if (!cancelled) setPhone(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const device = health.data?.location ?? null;
  const position = phone?.ok ? phone.position : null;
  const distance = device && position ? haversineMetres(position, device) : null;
  const within = distance === null ? null : distance <= RULES.locationToleranceMetres;

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason="Finding your phone’s position"
      primary={{
        label: 'Run check',
        disabled: phone === null,
        loading: runner.isPending,
        // No position (permission denied) is fine: the server then checks the device fix alone.
        onClick: () => runner.run(position ? { phone: position } : {}),
      }}
    >
      {distance !== null && (
        <Card
          data-testid="location-distance"
          data-within={String(within)}
          className={clsx('text-center', within ? 'bg-success-soft' : 'bg-danger-soft')}
        >
          <p className="text-label font-semibold text-ink-soft">Device is</p>
          <p
            className={clsx(
              'id-text text-3xl font-extrabold',
              within ? 'text-success' : 'text-danger',
            )}
          >
            {formatDistance(distance)}
          </p>
          <p className="text-body text-ink-soft">
            from your phone. It must be within {formatDistance(RULES.locationToleranceMetres)}.
          </p>
        </Card>
      )}

      <HealthGate query={health}>
        {(data) => (
          <Card className="flex gap-3" data-testid="location-device">
            <MapPin
              size={20}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-brand-600"
            />
            <div className="min-w-0 flex-1">
              <h3 className="text-label font-semibold tracking-wide text-muted uppercase">
                Device location
              </h3>
              {data.location ? (
                <>
                  <p className="mt-1 text-body font-bold text-ink">
                    {data.location.label ?? 'GPS fix received'}
                  </p>
                  <p className="id-text text-label text-muted">{formatCoords(data.location)}</p>
                </>
              ) : (
                <p className="mt-1 text-body font-bold text-danger">No GPS fix yet</p>
              )}
              <p className="mt-1 text-label text-muted">
                Last updated {formatAgo(data.lastPacketAt, now)}
              </p>
            </div>
          </Card>
        )}
      </HealthGate>

      <Card className="flex gap-3" data-testid="location-phone">
        <Smartphone
          size={20}
          strokeWidth={2}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-brand-600"
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-label font-semibold tracking-wide text-muted uppercase">
            Your phone
          </h3>
          {phone === null ? (
            <p className="mt-1 flex items-center gap-2 text-body text-ink-soft" role="status">
              <Spinner size={18} /> Finding your position
            </p>
          ) : phone.ok ? (
            <>
              <p className="id-text mt-1 text-body font-bold text-ink">
                {formatCoords(phone.position)}
              </p>
              <p className="text-label text-muted">
                Accurate to about {formatDistance(phone.position.accuracyMetres)}
              </p>
            </>
          ) : (
            <p className="mt-1 text-body text-ink-soft" data-testid="location-phone-unavailable">
              {NO_POSITION_COPY[phone.reason]}
            </p>
          )}
          {phone !== null && (
            <Button
              variant="secondary"
              className="mt-3"
              data-testid="location-retry"
              onClick={locate}
              icon={<LocateFixed size={18} strokeWidth={2} aria-hidden="true" />}
            >
              {phone.ok ? 'Update my position' : 'Try again'}
            </Button>
          )}
        </div>
      </Card>

      <Checklist
        items={[
          { label: 'Device has a GPS fix', ok: health.data ? device !== null : null },
          ...(position
            ? [
                {
                  label: `Device is within ${formatDistance(RULES.locationToleranceMetres)} of your phone`,
                  ok: within,
                },
              ]
            : []),
        ]}
      />
    </StepLayout>
  );
}
