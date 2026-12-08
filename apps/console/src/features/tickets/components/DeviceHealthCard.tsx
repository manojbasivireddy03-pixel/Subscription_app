import type { DeviceHealth } from '@fsm/contract';
import { DEVICE_TYPE_LABEL } from '@fsm/contract';
import { RefreshCw, SatelliteDish, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useSimulatorAvailable } from '@/features/config/queries';
import { isNotFound } from '@/lib/errors';
import { healthReadings } from '../lib/health';
import { Readings } from './Readings';

/**
 * Live readings of a tracker with a refresh button. Used for the ticket's bound tracker
 * (drawer and review page) and for the simulator's result panel.
 */
export function DeviceHealthCard({
  title = 'Device health',
  health,
  isPending,
  isFetching,
  error,
  onRefresh,
  columns = 3,
  missingHint = 'Readings appear once the technician enters the IMEI of the tracker.',
  showSimulateLink = true,
}: {
  title?: string;
  health: DeviceHealth | undefined;
  isPending: boolean;
  isFetching: boolean;
  error: unknown;
  onRefresh: () => void;
  columns?: 2 | 3 | 4;
  /** Shown when the API knows no tracker for this ticket yet. */
  missingHint?: string;
  /** Link to the simulator for this device (only offered when the simulator is active). */
  showSimulateLink?: boolean;
}) {
  const simulator = useSimulatorAvailable();
  return (
    <div data-testid="device-health">
      <SectionHeading
        title={title}
        aside={
          health && columns !== 2 ? (
            <span className="code-like" data-testid="device-health-identifier">
              {DEVICE_TYPE_LABEL[health.deviceType]} {health.identifier}
            </span>
          ) : undefined
        }
        action={
          <div className="flex shrink-0 items-center gap-1.5">
            {health && showSimulateLink && simulator.available ? (
              <Link
                to={`/simulator?device=${encodeURIComponent(health.identifier)}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[13px] font-semibold text-ink-soft hover:bg-sunken"
                data-testid="device-health-simulate"
              >
                <SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
                Simulate
              </Link>
            ) : null}
            <Button
              size="sm"
              loading={isFetching}
              onClick={onRefresh}
              icon={<RefreshCw size={14} strokeWidth={2} aria-hidden="true" />}
              data-testid="device-health-refresh"
            >
              Refresh
            </Button>
          </div>
        }
      />
      {/* In the narrow layout the identifier gets its own line instead of being cut off. */}
      {health && columns === 2 ? (
        <p className="code-like mt-1 text-[13px] text-muted" data-testid="device-health-identifier">
          {DEVICE_TYPE_LABEL[health.deviceType]} {health.identifier}
        </p>
      ) : null}
      <div className="mt-3">
        {health ? (
          <Readings readings={healthReadings(health, { live: true })} columns={columns} />
        ) : isPending ? (
          <div className="grid grid-cols-3 gap-4" role="status" aria-label="Loading device health">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        ) : isNotFound(error) ? (
          <EmptyState
            icon={SatelliteDish}
            title="No tracker on this ticket yet"
            description={missingHint}
            className="py-6"
          />
        ) : (
          <ErrorState
            error={error}
            title="Could not read the device"
            onRetry={onRefresh}
            className="py-6"
          />
        )}
      </div>
    </div>
  );
}
