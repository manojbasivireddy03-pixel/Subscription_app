import type { StreamStatus } from '@fsm/contract';
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';

interface ConnectionState {
  /** State of the realtime stream; `idle` while signed out. */
  stream: StreamStatus | 'idle';
  setStream: (stream: StreamStatus | 'idle') => void;
}

export const useConnection = create<ConnectionState>()((set) => ({
  stream: 'idle',
  setStream: (stream) => set({ stream }),
}));

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** Whether the browser believes it has a network connection. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}
