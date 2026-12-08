import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { Toaster } from '@/components/ui/Toaster';
import { primeAlerts } from '@/lib/alert';
import { queryClient } from '@/lib/queryClient';
import { ErrorBoundary } from './ErrorBoundary';
import { router } from './router';

export function App() {
  useEffect(() => primeAlerts(), []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
