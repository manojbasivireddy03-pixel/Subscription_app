import clsx from 'clsx';
import type { ReactNode } from 'react';

export function Card({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  'data-testid'?: string;
}) {
  return (
    <section
      className={clsx('rounded-card border border-line bg-card shadow-card', className)}
      {...rest}
    >
      {children}
    </section>
  );
}

/** Heading row of a card or panel, with room for one action on the right. */
export function SectionHeading({
  title,
  aside,
  action,
  className,
}: {
  title: string;
  /** Short supporting text next to the title, e.g. a count. */
  aside?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('flex min-h-9 items-center justify-between gap-3', className)}>
      <div className="flex min-w-0 items-baseline gap-2">
        <h3 className="text-[15px] font-bold text-ink">{title}</h3>
        {aside ? <span className="truncate text-[13px] text-muted">{aside}</span> : null}
      </div>
      {action}
    </div>
  );
}

/** Label / value pairs. Two columns by default; `wide` items span the row. */
export function Facts({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={clsx('grid grid-cols-2 gap-x-6 gap-y-3.5', className)}>{children}</dl>;
}

export function Fact({
  label,
  children,
  wide = false,
  codeLike = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
  codeLike?: boolean;
}) {
  return (
    <div className={clsx('min-w-0', wide && 'col-span-2')}>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd
        className={clsx('mt-0.5 text-sm font-medium break-words text-ink', codeLike && 'code-like')}
      >
        {children}
      </dd>
    </div>
  );
}
