import clsx from 'clsx';
import type { ReactNode } from 'react';
import { usePageHeading } from '@/lib/pageHeading';

/**
 * Page frame. The title and description go to the top bar; here the optional toolbar
 * (filters) with the page's actions on its right, then the content. With `fill`, the content
 * area does not scroll itself so a table card can own the scroll and keep its header pinned.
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
  usePageHeading(title, description);
  return (
    <div className="flex h-full min-w-0 flex-col" data-testid={testId}>
      {toolbar ? (
        <div className="flex shrink-0 items-end gap-3 px-8 pt-6 pb-4">
          <div className="min-w-0 flex-1">{toolbar}</div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : actions ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-8 pt-6 pb-5">
          {actions}
        </div>
      ) : null}
      <div
        className={clsx(
          'min-h-0 flex-1 px-8 pb-8',
          !toolbar && !actions && 'pt-4',
          fill ? 'flex flex-col overflow-hidden' : 'overflow-y-auto',
        )}
      >
        {children}
      </div>
    </div>
  );
}
