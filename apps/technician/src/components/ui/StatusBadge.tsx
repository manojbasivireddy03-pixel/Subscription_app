import type { Tone } from '@fsm/contract';
import clsx from 'clsx';

/** Tone → theme utilities, as laid out in the design brief. */
const TONE: Record<Tone, { dot: string; text: string; soft: string }> = {
  neutral: { dot: 'bg-ink', text: 'text-ink', soft: 'bg-sunken' },
  progress: { dot: 'bg-brand-600', text: 'text-brand-600', soft: 'bg-brand-50' },
  info: { dot: 'bg-info', text: 'text-info', soft: 'bg-info-soft' },
  success: { dot: 'bg-success', text: 'text-success', soft: 'bg-success-soft' },
  warning: { dot: 'bg-warning', text: 'text-warning', soft: 'bg-warning-soft' },
  danger: { dot: 'bg-danger', text: 'text-danger', soft: 'bg-danger-soft' },
};

export function toneClasses(tone: Tone) {
  return TONE[tone];
}

interface StatusBadgeProps {
  label: string;
  tone: Tone;
  /** `pill` adds the tone's soft background. */
  variant?: 'plain' | 'pill';
  className?: string;
}

/** Status as a dot plus words: colour is never the only signal. */
export function StatusBadge({ label, tone, variant = 'plain', className }: StatusBadgeProps) {
  const t = TONE[tone];
  return (
    <span
      className={clsx(
        'inline-flex max-w-full items-center gap-1.5 text-label font-semibold',
        t.text,
        variant === 'pill' && ['rounded-full px-2.5 py-1', t.soft],
        className,
      )}
    >
      <span aria-hidden="true" className={clsx('size-2 shrink-0 rounded-full', t.dot)} />
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}
