import type { StreamStatus } from '@fsm/contract';
import { create } from 'zustand';

interface RealtimeState {
  /** State of the server-sent events stream. `idle` before sign-in. */
  status: StreamStatus | 'idle';
  setStatus: (status: StreamStatus | 'idle') => void;
}

export const useRealtime = create<RealtimeState>((set) => ({
  status: 'idle',
  setStatus: (status) => set({ status }),
}));
