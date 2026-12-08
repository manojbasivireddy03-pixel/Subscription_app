import type { Tone } from '@fsm/contract';
import clsx from 'clsx';
import type { ReactNode } from 'react';

/** Tone to tokens, as laid out in the design brief. */
const TONE: Record<Tone, { text: string; soft: string; dot: string }> = {
  neutral: { text: 'text-ink', soft: 'bg-sunken', dot: 'bg-ink' },
  progress: { text: 'text-brand-600', soft: 'bg-brand-50', dot: 'bg-brand-600' },
  info: { text: 'text-info', soft: 'bg-info-soft', dot: 'bg-info' },
  success: { text: 'text-success', soft: 'bg-success-soft', dot: 'bg-success' },
  warning: { text: 'text-warning', soft: 'bg-warning-soft', dot: 'bg-warning' },
  danger: { text: 'text-danger', soft: 'bg-danger-soft', dot: 'bg-danger' },
};

/** Status as a dot plus a text label; colour is never the only signal. */
export function Badge({
  tone,
  children,
  className,
  title,
}: {
  tone: Tone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const t = TONE[tone];
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex max-w-full items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-2 text-[13px] font-semibold whitespace-nowrap',
        t.soft,
        t.text,
        className,
      )}
    >
      <span aria-hidden="true" className={clsx('size-1.5 shrink-0 rounded-full', t.dot)} />
      <span className="truncate">{children}</span>
    </span>
  );
}
