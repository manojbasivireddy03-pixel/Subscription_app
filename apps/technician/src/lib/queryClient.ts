import { ApiError } from '@fsm/contract';
import { QueryClient } from '@tanstack/react-query';
import { useSession } from './session';

/** Retry only what can succeed on a second try: dropped connections and server faults. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: shouldRetry,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    // Mutations are attempted even when the browser thinks it is offline, so a tap is
    // answered at once with "No connection" instead of spinning until the network returns.
    mutations: { retry: false, networkMode: 'always' },
  },
});

// Signing out (or an expired token) must not leave another technician's data in memory.
useSession.subscribe((state, previous) => {
  if (previous.token && !state.token) queryClient.clear();
});
