import clsx from 'clsx';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';

const EMPHASIS = {
  warning: { bar: 'bg-warning', value: 'text-warning' },
  info: { bar: 'bg-info', value: 'text-info' },
  danger: { bar: 'bg-danger', value: 'text-danger' },
} as const;

/** One counter. The whole tile is a link to the list behind the number. */
export function StatTile({
  label,
  value,
  hint,
  to,
  emphasis,
  testId,
}: {
  label: string;
  value: number | undefined;
  hint?: string | undefined;
  to: string;
  /** Tints the number when it is above zero, for counters that mean "someone should act". */
  emphasis?: keyof typeof EMPHASIS | undefined;
  testId: string;
}) {
  const active = emphasis !== undefined && (value ?? 0) > 0;
  return (
    <Link
      to={to}
      data-testid={testId}
      data-value={value}
      className="group relative flex flex-col overflow-hidden rounded-card border border-line bg-card px-5 pt-4 pb-4 shadow-card transition-colors hover:border-brand-300"
    >
      {active ? (
        <span
          aria-hidden="true"
          className={clsx('absolute inset-y-0 left-0 w-1', EMPHASIS[emphasis].bar)}
        />
      ) : null}
      <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ink-soft">
        {label}
        <ArrowUpRight
          size={16}
          strokeWidth={2}
          aria-hidden="true"
          className="text-faint transition-colors group-hover:text-brand-600"
        />
      </span>
      {value === undefined ? (
        <Skeleton className="mt-2 h-9 w-14" />
      ) : (
        <span
          className={clsx(
            'mt-1 text-[34px] leading-none font-bold tracking-tight tabular-nums',
            active ? EMPHASIS[emphasis].value : 'text-ink',
          )}
        >
          {value}
        </span>
      )}
      <span className="mt-2 min-h-[18px] text-[13px] leading-snug text-muted">{hint}</span>
    </Link>
  );
}
