import clsx from 'clsx';
import type { ReactNode } from 'react';

interface ChipProps {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  /** Count shown after the label. */
  count?: number;
  testId?: string;
}

/** A toggleable filter chip. The 48 px row it sits in is the tap target. */
export function Chip({ selected, onClick, children, count, testId }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid={testId}
      onClick={onClick}
      className="group flex min-h-12 shrink-0 items-center"
    >
      <span
        className={clsx(
          'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-body font-semibold',
          'whitespace-nowrap transition-colors',
          selected
            ? 'border-brand-600 bg-brand-600 text-white'
            : 'border-line bg-card text-ink-soft group-active:bg-surface',
        )}
      >
        {children}
        {count !== undefined && (
          <span className={clsx('id-text text-label', selected ? 'text-brand-100' : 'text-muted')}>
            {count}
          </span>
        )}
      </span>
    </button>
  );
}
