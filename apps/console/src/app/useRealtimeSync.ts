import type { RealtimeEvent } from '@fsm/contract';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { useRealtime } from '@/lib/realtime';
import { useSession } from '@/lib/session';

/**
 * Events are hints: each one marks the queries it could have changed as stale and
 * TanStack Query refetches the ones on screen. Nothing is patched from the payload.
 */
function invalidateFor(client: QueryClient, event: RealtimeEvent) {
  const invalidate = (queryKey: readonly unknown[]) => void client.invalidateQueries({ queryKey });
  switch (event.type) {
    case 'ticket.updated':
      invalidate(queryKeys.tickets.lists);
      invalidate(queryKeys.tickets.detail(event.ticketId)); // also its offers and device health
      invalidate(queryKeys.dashboard.all);
      invalidate(queryKeys.technicians.all); // workload counters
      // Approval installs the bound devices; cancelling frees them.
      if (event.status === 'CLOSED' || event.status === 'CANCELLED') {
        invalidate(queryKeys.devices.all);
      }
      break;
    case 'review.changed':
      invalidate(queryKeys.tickets.lists); // the review queue is a ticket list
      invalidate(queryKeys.dashboard.all);
      break;
    case 'inventory.changed':
      invalidate(queryKeys.devices.all);
      invalidate(queryKeys.technicians.all);
      break;
    case 'offer.created':
    case 'offer.closed':
    case 'ping':
      break;
  }
}

/** Keeps the query cache in step with the server while someone is signed in. */
export function useRealtimeSync() {
  const client = useQueryClient();
  const token = useSession((state) => state.token);

  useEffect(() => {
    const { setStatus } = useRealtime.getState();
    if (!token) {
      setStatus('idle');
      return;
    }
    let active = true;
    let openedBefore = false;
    const stop = api.subscribe(
      (event) => {
        if (active) invalidateFor(client, event);
      },
      (status) => {
        if (!active) return;
        setStatus(status);
        if (status !== 'open') return;
        // Events sent while the stream was down are gone; refresh everything once.
        if (openedBefore) void client.invalidateQueries();
        openedBefore = true;
      },
    );
    return () => {
      active = false;
      stop();
      setStatus('idle');
    };
  }, [client, token]);
}
