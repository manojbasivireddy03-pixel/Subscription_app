import clsx from 'clsx';
import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { Skeleton } from './Skeleton';

/**
 * Card that owns the scroll: the table body scrolls inside it, so the header row
 * stays pinned (`position: sticky`) and the pagination bar never leaves the screen.
 */
export function TableCard({
  children,
  footer,
  className,
}: {
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-card shadow-card',
        className,
      )}
    >
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      {footer ? <div className="shrink-0 border-t border-line">{footer}</div> : null}
    </div>
  );
}

export function Table({ className, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return (
    <table
      className={clsx('w-full border-separate border-spacing-0 text-sm', className)}
      {...rest}
    />
  );
}

type Align = 'left' | 'right' | 'center';
const ALIGN: Record<Align, string> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
};

export function Th({
  align = 'left',
  className,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { align?: Align }) {
  return (
    <th
      scope="col"
      className={clsx(
        'sticky top-0 z-10 h-10 border-b border-line bg-surface px-3 text-[13px] font-semibold whitespace-nowrap text-muted first:pl-5 last:pr-5',
        ALIGN[align],
        className,
      )}
      {...rest}
    />
  );
}

export function Td({
  align = 'left',
  numeric = false,
  className,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { align?: Align; numeric?: boolean }) {
  return (
    <td
      className={clsx(
        'h-11 border-b border-line px-3 py-1.5 align-middle first:pl-5 last:pr-5',
        ALIGN[numeric ? 'right' : align],
        numeric && 'tabular-nums',
        className,
      )}
      {...rest}
    />
  );
}

/** Row styling shared by clickable and static rows. */
export function rowClass(options: { interactive?: boolean; selected?: boolean } = {}): string {
  return clsx(
    'group/row [&:last-child>td]:border-b-0',
    options.interactive && 'cursor-pointer hover:bg-surface focus-visible:bg-surface',
    options.selected && 'bg-brand-50 hover:bg-brand-50',
  );
}

/** Skeleton rows shaped like the table they stand in for. */
export function SkeletonRows({ columns, rows = 8 }: { columns: number; rows?: number }) {
  const widths = ['w-16', 'w-28', 'w-24', 'w-32', 'w-20', 'w-24', 'w-20', 'w-20'];
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden="true">
          {Array.from({ length: columns }, (_, c) => (
            <Td key={c}>
              <Skeleton className={clsx('h-3.5', widths[(c + r) % widths.length])} />
            </Td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Full-width cell for empty and error states inside a table body. */
export function TableMessage({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns} className="p-0">
        {children}
      </td>
    </tr>
  );
}
