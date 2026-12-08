import clsx from 'clsx';
import { CloudOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { errorMessage } from '@/lib/errors';
import { Button } from './Button';

interface EmptyStateProps {
  icon: ReactNode;
  /** One line that says what is (not) here. */
  text: string;
  action?: ReactNode;
  className?: string;
  testId?: string;
}

export function EmptyState({ icon, text, action, className, testId }: EmptyStateProps) {
  return (
    <div
      data-testid={testId}
      className={clsx('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}
    >
      <div
        aria-hidden="true"
        className="flex size-14 items-center justify-center rounded-full bg-sunken text-muted"
      >
        {icon}
      </div>
      <p className="text-body text-ink-soft">{text}</p>
      {action}
    </div>
  );
}

interface ErrorStateProps {
  error: unknown;
  /** What we were trying to load, e.g. "your tickets". */
  what: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

/** Shown in place of a list or screen that failed to load. */
export function ErrorState({ error, what, onRetry, retrying, className }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={clsx('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}
    >
      <div
        aria-hidden="true"
        className="flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger"
      >
        <CloudOff size={24} strokeWidth={2} />
      </div>
      <div>
        <p className="text-body font-semibold text-ink">We could not load {what}</p>
        <p className="mt-1 text-body text-ink-soft">{errorMessage(error)}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry} loading={retrying}>
          Try again
        </Button>
      )}
    </div>
  );
}
