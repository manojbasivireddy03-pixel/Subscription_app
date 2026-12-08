import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useEffect } from 'react';
import { create } from 'zustand';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastState {
  items: ToastItem[];
  push: (tone: ToastTone, message: string) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

const useToasts = create<ToastState>((set) => ({
  items: [],
  push: (tone, message) =>
    set((state) => ({ items: [...state.items.slice(-3), { id: nextId++, tone, message }] })),
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
}));

/** Report the result of an action. Callable from anywhere, including mutation callbacks. */
export const toast = {
  success: (message: string) => useToasts.getState().push('success', message),
  error: (message: string) => useToasts.getState().push('error', message),
  info: (message: string) => useToasts.getState().push('info', message),
};

const LIFETIME_MS: Record<ToastTone, number> = { success: 5000, info: 5000, error: 9000 };

const TONE = {
  success: { icon: CircleCheck, accent: 'text-success' },
  error: { icon: CircleAlert, accent: 'text-danger' },
  info: { icon: Info, accent: 'text-info' },
} as const;

function ToastCard({ item }: { item: ToastItem }) {
  const dismiss = useToasts((state) => state.dismiss);
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(item.id), LIFETIME_MS[item.tone]);
    return () => window.clearTimeout(timer);
  }, [dismiss, item.id, item.tone]);

  const { icon: Icon, accent } = TONE[item.tone];
  return (
    <div
      role={item.tone === 'error' ? 'alert' : 'status'}
      data-testid={`toast-${item.tone}`}
      className="animate-pop-in pointer-events-auto flex w-full items-start gap-3 rounded-card bg-ink py-3 pr-2 pl-4 text-sm text-white shadow-raised"
    >
      <span
        className={clsx(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-white',
          accent,
        )}
      >
        <Icon size={20} strokeWidth={2} aria-hidden="true" />
      </span>
      <p className="min-w-0 flex-1 py-0.5 leading-snug font-medium">{item.message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => dismiss(item.id)}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
      >
        <X size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Mount once, near the root. Toasts sit at the top so they never cover a bottom action bar. */
export function Toaster() {
  const items = useToasts((state) => state.items);
  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex flex-col items-center gap-2 px-4"
    >
      <div className="flex w-full max-w-md flex-col gap-2">
        {items.map((item) => (
          <ToastCard key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}
