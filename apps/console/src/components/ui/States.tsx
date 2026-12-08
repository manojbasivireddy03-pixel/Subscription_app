import clsx from 'clsx';
import { CircleAlert, type LucideIcon, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { errorMessage } from '@/lib/errors';
import { Button } from './Button';

/** What a list shows when there is nothing in it: an icon, one line, and a way forward. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'flex flex-col items-center justify-center px-6 py-12 text-center',
        className,
      )}
      data-testid="empty-state"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-sunken text-muted">
        <Icon size={20} strokeWidth={2} aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** What a list shows when loading failed: what happened and a retry. */
export function ErrorState({
  error,
  title = 'Could not load this',
  onRetry,
  className,
}: {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={clsx(
        'flex flex-col items-center justify-center px-6 py-12 text-center',
        className,
      )}
      data-testid="error-state"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <CircleAlert size={20} strokeWidth={2} aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] text-muted">{errorMessage(error)}</p>
      {onRetry ? (
        <Button
          className="mt-4"
          size="sm"
          onClick={onRetry}
          icon={<RotateCw size={14} strokeWidth={2} aria-hidden="true" />}
        >
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/** Inline message inside a form or panel. */
export function Notice({
  tone,
  children,
  className,
  ...rest
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  children: ReactNode;
  className?: string;
  role?: 'alert' | 'status';
  'data-testid'?: string;
}) {
  const TONES = {
    info: 'bg-info-soft text-info',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    danger: 'bg-danger-soft text-danger',
  } as const;
  return (
    <div
      className={clsx(
        'rounded-control px-3.5 py-2.5 text-[13px] leading-relaxed font-medium',
        TONES[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
