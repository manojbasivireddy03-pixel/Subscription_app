import clsx from 'clsx';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface PageHeaderProps {
  title: string;
  /** Where the back arrow goes. Always a real destination, never history.back(). */
  backTo: string;
  backLabel?: string;
  /** Buttons on the right. They keep their space; the title wraps, then truncates, instead. */
  actions?: ReactNode;
  /** Extra rows under the title bar, e.g. the stepper. */
  children?: ReactNode;
}

/**
 * Header of an inner screen: back arrow, title, actions. A title too long for one line
 * ("TN22DK7302 Fuel Sensor" on a narrow phone) takes a second line before it truncates.
 */
export function PageHeader({
  title,
  backTo,
  backLabel = 'Back',
  actions,
  children,
}: PageHeaderProps) {
  return (
    <header className="sticky top-(--banner-h) z-20 border-b border-line bg-card pt-safe group-data-[banner=true]/frame:pt-0">
      <div className="flex min-h-14 items-center gap-1 px-1">
        <Link
          to={backTo}
          aria-label={backLabel}
          data-testid="header-back"
          className="flex size-12 shrink-0 items-center justify-center rounded-full text-ink active:bg-sunken"
        >
          <ArrowLeft size={24} strokeWidth={2} aria-hidden="true" />
        </Link>
        <h1
          className="id-text line-clamp-2 min-w-0 flex-1 text-lg leading-6 font-bold break-words text-ink"
          data-testid="header-title"
          title={title}
        >
          {title}
        </h1>
        {actions && <div className="flex shrink-0 items-center gap-1 pr-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** The bar pinned to the bottom edge that holds a screen's one primary action. */
export function ActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={clsx(
        'sticky bottom-0 z-20 mt-auto border-t border-line bg-card px-4 pt-3 pb-safe',
        className,
      )}
    >
      {children}
    </div>
  );
}
