import clsx from 'clsx';
import type { ReactNode } from 'react';

/**
 * Page frame: title row with the primary action on the right, optional toolbar
 * (filters), then the content. With `fill`, the content area does not scroll itself
 * so a table card can own the scroll and keep its header pinned.
 */
export function Page({
  title,
  description,
  actions,
  toolbar,
  children,
  fill = false,
  testId,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
  fill?: boolean;
  testId?: string;
}) {
  return (
    <div className="flex h-full min-w-0 flex-col" data-testid={testId}>
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-3 px-8 pt-7 pb-5">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight text-ink">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      {toolbar ? <div className="shrink-0 px-8 pb-4">{toolbar}</div> : null}
      <div
        className={clsx(
          'min-h-0 flex-1 px-8 pb-8',
          fill ? 'flex flex-col overflow-hidden' : 'overflow-y-auto',
        )}
      >
        {children}
      </div>
    </div>
  );
}
