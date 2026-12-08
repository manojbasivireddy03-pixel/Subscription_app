import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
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
const LIFETIME_MS: Record<ToastTone, number> = { success: 3500, info: 4500, error: 6000 };

export const useToasts = create<ToastState>()((set, get) => ({
  items: [],
  push: (tone, message) => {
    // The same message twice in a row is noise: keep one.
    if (get().items.some((t) => t.tone === tone && t.message === message)) return;
    const id = nextId++;
    // Toasts cover the header, so keep them few: a new one replaces older good news,
    // while an error stays up alongside it until it times out or is dismissed.
    set((state) => ({
      items: [...state.items.filter((t) => t.tone === 'error').slice(-1), { id, tone, message }],
    }));
    window.setTimeout(() => get().dismiss(id), LIFETIME_MS[tone]);
  },
  dismiss: (id) => set((state) => ({ items: state.items.filter((t) => t.id !== id) })),
}));

/** Fire-and-forget feedback from anywhere, including outside React. */
export const toast = {
  success: (message: string) => useToasts.getState().push('success', message),
  error: (message: string) => useToasts.getState().push('error', message),
  info: (message: string) => useToasts.getState().push('info', message),
};
