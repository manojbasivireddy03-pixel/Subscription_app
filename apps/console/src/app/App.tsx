import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { Toaster } from '@/components/ui/Toast';
import { queryClient } from '@/lib/queryClient';
import { useSession } from '@/lib/session';
import { router } from './router';

/** Drop every cached response when the session ends so the next user starts clean. */
function useClearCacheOnSignOut() {
  useEffect(
    () =>
      useSession.subscribe((state, previous) => {
        if (previous.token && !state.token) queryClient.clear();
      }),
    [],
  );
}

export function App() {
  useClearCacheOnSignOut();
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  );
}
