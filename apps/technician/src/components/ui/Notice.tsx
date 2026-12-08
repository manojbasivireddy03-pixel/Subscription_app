import type { Tone } from '@fsm/contract';
import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { toneClasses } from './StatusBadge';

const ICON: Record<Tone, typeof Info> = {
  neutral: Info,
  progress: Info,
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
};

interface NoticeProps {
  tone: Tone;
  title?: string;
  children?: ReactNode;
  /** `alert` interrupts a screen reader; use it for errors that block the task. */
  role?: 'alert' | 'status' | 'note';
  className?: string;
  testId?: string;
}

/** An inline banner: icon, optional title, plain-language body. */
export function Notice({ tone, title, children, role = 'note', className, testId }: NoticeProps) {
  const Icon = ICON[tone];
  const t = toneClasses(tone);
  return (
    <div
      role={role}
      data-testid={testId}
      className={clsx('flex gap-3 rounded-card p-3.5', t.soft, className)}
    >
      <Icon
        size={20}
        strokeWidth={2}
        aria-hidden="true"
        className={clsx('mt-0.5 shrink-0', t.text)}
      />
      <div className="min-w-0 flex-1 text-body text-ink">
        {title && <p className={clsx('font-semibold', t.text)}>{title}</p>}
        {children}
      </div>
    </div>
  );
}
