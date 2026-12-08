import clsx from 'clsx';
import { useSyncExternalStore } from 'react';
import { useRealtime } from '@/lib/realtime';

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

/** Tells the user whether lists are updating by themselves right now. */
export function RealtimeIndicator() {
  const status = useRealtime((state) => state.status);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);

  const state = !online ? 'offline' : status === 'open' ? 'live' : 'reconnecting';
  const copy = {
    live: { label: 'Live updates on', hint: 'Lists refresh by themselves as jobs change.' },
    reconnecting: {
      label: 'Reconnecting',
      hint: 'Live updates are paused. Lists still refresh when you return to them.',
    },
    offline: { label: 'You are offline', hint: 'Check your network connection.' },
  }[state];

  return (
    <p
      role="status"
      title={copy.hint}
      data-testid="realtime-status"
      data-state={state}
      className="flex items-center gap-2 text-[13px] font-medium text-white/72"
    >
      <span
        aria-hidden="true"
        className={clsx(
          'size-2 shrink-0 rounded-full',
          state === 'live' && 'bg-success ring-2 ring-white/25',
          state === 'reconnecting' && 'animate-pulse bg-warning ring-2 ring-white/25',
          state === 'offline' && 'bg-danger ring-2 ring-white/25',
        )}
      />
      {copy.label}
    </p>
  );
}
