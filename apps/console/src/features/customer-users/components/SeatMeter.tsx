import clsx from 'clsx';

/** "3 of 5 users" with a small bar; amber when full, red when over or with no plan. */
export function SeatMeter({
  used,
  allowed,
  className,
}: {
  used: number;
  allowed: number;
  className?: string;
}) {
  const ratio = allowed > 0 ? Math.min(used / allowed, 1) : 1;
  const tone = allowed === 0 || used > allowed ? 'danger' : used === allowed ? 'warning' : 'ok';
  return (
    <div className={clsx('min-w-28', className)}>
      <p
        className={clsx(
          'text-[13px]',
          tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-ink-soft',
        )}
      >
        {allowed === 0 ? 'No software plan' : `${used} of ${allowed} users`}
      </p>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={allowed}
        aria-valuenow={used}
        aria-label="Users in use"
      >
        <div
          className={clsx(
            'h-full rounded-full',
            tone === 'danger' ? 'bg-danger' : tone === 'warning' ? 'bg-warning' : 'bg-brand-600',
          )}
          style={{ width: `${Math.round(ratio * 100)}%` }}
        />
      </div>
    </div>
  );
}
