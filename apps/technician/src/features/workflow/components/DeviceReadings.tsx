import { formatAgo, type DeviceHealth } from '@fsm/contract';
import type { UseQueryResult } from '@tanstack/react-query';
import clsx from 'clsx';
import { BadgeCheck, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { errorMessage, isApiError } from '@/lib/errors';
import { groupDigits } from '@/lib/format';
import { useNow } from '@/lib/hooks';

type Verdict = 'good' | 'bad' | 'plain';

const VERDICT: Record<Verdict, string> = {
  good: 'text-success',
  bad: 'text-danger',
  plain: 'text-ink',
};

interface ReadingProps {
  label: string;
  value: ReactNode;
  verdict?: Verdict;
  testId?: string;
}

/** One reading: label over value, value coloured by good or bad and worded so too. */
export function Reading({ label, value, verdict = 'plain', testId }: ReadingProps) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-muted">{label}</dt>
      <dd
        data-testid={testId}
        data-verdict={verdict}
        className={clsx('id-text text-body font-bold break-words', VERDICT[verdict])}
      >
        {value}
      </dd>
    </div>
  );
}

interface DeviceReadingsProps {
  health: DeviceHealth;
  /** Colour ignition by what this step wants: on, off, or no opinion. */
  wantIgnition?: boolean;
  title?: string;
  onReload?: () => void;
  reloading?: boolean;
  /** Extra readings appended below (e.g. last location on the repair check). */
  children?: ReactNode;
}

/** The live readings card: status, ignition and power in a row, identity underneath. */
export function DeviceReadings({
  health,
  wantIgnition,
  title = 'Live device data',
  onReload,
  reloading,
  children,
}: DeviceReadingsProps) {
  const now = useNow(10_000);
  const ignitionVerdict: Verdict =
    wantIgnition === undefined ? 'plain' : health.ignition === wantIgnition ? 'good' : 'bad';

  return (
    <section className="rounded-card bg-card p-4 shadow-card" data-testid="device-readings">
      <h3 className="text-label font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-4">
        <Reading
          label="Device status"
          value={health.online ? 'Active' : 'Inactive'}
          verdict={health.online ? 'good' : 'bad'}
          testId="reading-status"
        />
        <Reading
          label="Ignition"
          value={health.ignition ? 'On' : 'Off'}
          verdict={ignitionVerdict}
          testId="reading-ignition"
        />
        <Reading
          label="Power"
          value={health.powerConnected ? 'Plugged in' : 'Unplugged'}
          verdict={health.powerConnected ? 'good' : 'bad'}
          testId="reading-power"
        />
        <div className="col-span-3 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-line pt-3.5 max-[379px]:grid-cols-1">
          <div className="min-w-0">
            <dt className="text-label text-muted">SIM number</dt>
            <dd
              className="id-text text-body font-bold break-all text-ink"
              data-testid="reading-sim"
            >
              {health.simNumber ?? 'No SIM'}
            </dd>
            <dd
              data-testid="reading-sim-verified"
              data-verified={health.simVerified}
              className={clsx(
                'mt-0.5 flex items-center gap-1 text-label font-semibold',
                health.simVerified ? 'text-success' : 'text-danger',
              )}
            >
              {health.simVerified && <BadgeCheck size={16} strokeWidth={2} aria-hidden="true" />}
              {health.simVerified ? 'Verified' : 'Not verified'}
            </dd>
          </div>
          <Reading label="IMEI" value={groupDigits(health.identifier)} testId="reading-imei" />
        </div>
        {children}
      </dl>
      <div className="mt-3 flex min-h-12 items-center justify-between gap-3 border-t border-line pt-2">
        <p className="text-label text-muted">
          Last updated{' '}
          <span className="font-semibold text-ink-soft" data-testid="reading-updated">
            {formatAgo(health.lastPacketAt, now)}
          </span>
        </p>
        {onReload && (
          <Button
            variant="ghost"
            onClick={onReload}
            data-testid="readings-reload"
            icon={
              <RefreshCw
                size={18}
                strokeWidth={2}
                aria-hidden="true"
                className={reloading ? 'animate-spin' : undefined}
              />
            }
          >
            Reload
          </Button>
        )}
      </div>
    </section>
  );
}

interface HealthGateProps {
  query: UseQueryResult<DeviceHealth>;
  children: (health: DeviceHealth) => ReactNode;
}

/** Loading, "no device yet" and error states around anything that needs device health. */
export function HealthGate({ query, children }: HealthGateProps) {
  if (query.data) return <>{children(query.data)}</>;

  if (query.isPending) {
    return (
      <div
        role="status"
        aria-label="Reading device data"
        className="rounded-card bg-card p-4 shadow-card"
      >
        <Skeleton className="h-4 w-32" />
        <div className="mt-4 grid grid-cols-3 gap-3">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
        <Skeleton className="mt-4 h-10 w-full" />
      </div>
    );
  }

  if (isApiError(query.error, 'DEVICE_NOT_FOUND')) {
    return (
      <Notice tone="warning" title="No device linked yet" testId="health-no-device">
        <p className="mt-0.5">
          There is no tracker on this ticket to read. Complete the IMEI step first.
        </p>
      </Notice>
    );
  }

  return (
    <Notice tone="danger" role="alert" title="We could not read the device" testId="health-error">
      <p className="mt-0.5">{errorMessage(query.error)}</p>
      <Button
        variant="secondary"
        className="mt-3"
        onClick={() => void query.refetch()}
        loading={query.isFetching}
      >
        Try again
      </Button>
    </Notice>
  );
}
