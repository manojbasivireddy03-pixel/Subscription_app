import clsx from 'clsx';
import type { HTMLAttributes, ReactNode } from 'react';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={clsx('rounded-card bg-card p-4 shadow-card', className)} {...rest} />;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={clsx('text-base font-bold text-ink', className)}>{children}</h2>;
}

/** Small uppercase heading above a group of cards or rows. */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h2
      className={clsx(
        'px-1 text-label font-semibold tracking-wide text-muted uppercase',
        className,
      )}
    >
      {children}
    </h2>
  );
}

interface LabelValueProps {
  label: string;
  children: ReactNode;
  /** Stack the value under the label instead of beside it (long values). */
  stacked?: boolean;
  className?: string;
}

/** The label/value row used on every card: 13 px muted label, 15 px medium value. */
export function LabelValue({ label, children, stacked = false, className }: LabelValueProps) {
  return (
    <div
      className={clsx(
        stacked ? 'flex flex-col gap-0.5' : 'flex items-baseline justify-between gap-4',
        className,
      )}
    >
      <dt className="shrink-0 text-label text-muted">{label}</dt>
      <dd
        className={clsx(
          'min-w-0 text-body font-medium break-words text-ink',
          !stacked && 'text-right',
        )}
      >
        {children}
      </dd>
    </div>
  );
}
