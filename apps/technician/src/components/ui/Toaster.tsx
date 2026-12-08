import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { type ToastTone, useToasts } from './toast';

const STYLE: Record<ToastTone, { icon: typeof Info; accent: string }> = {
  success: { icon: CircleCheck, accent: 'text-success' },
  error: { icon: CircleAlert, accent: 'text-danger' },
  info: { icon: Info, accent: 'text-info' },
};

/** Toasts drop in from the top, above everything, and announce themselves politely. */
export function Toaster() {
  const items = useToasts((state) => state.items);
  const dismiss = useToasts((state) => state.dismiss);
  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      data-testid="toaster"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] mx-auto flex w-full max-w-app flex-col gap-2 px-3 pt-[calc(max(var(--banner-h),env(safe-area-inset-top))+0.5rem)]"
    >
      {items.map((item) => {
        const { icon: Icon, accent } = STYLE[item.tone];
        return (
          <div
            key={item.id}
            role={item.tone === 'error' ? 'alert' : 'status'}
            data-testid={`toast-${item.tone}`}
            className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-card bg-ink py-2 pr-1 pl-3.5 text-white shadow-raised"
          >
            <span className="mt-3 flex size-6 shrink-0 items-center justify-center rounded-full bg-card">
              <Icon size={18} strokeWidth={2.25} aria-hidden="true" className={accent} />
            </span>
            <p className="min-w-0 flex-1 py-3 text-body font-medium">{item.message}</p>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(item.id)}
              className={clsx(
                'flex size-12 shrink-0 items-center justify-center rounded-full text-white/70',
                'active:bg-white/10 focus-visible:outline-white',
              )}
            >
              <X size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
