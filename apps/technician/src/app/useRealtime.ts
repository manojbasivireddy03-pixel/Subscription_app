import type { NotificationKind, RealtimeEvent } from '@fsm/contract';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toast } from '@/components/ui/toast';
import { ACCEPT_OFFER_KEY } from '@/features/offers/queries';
import { useOfferQueue } from '@/features/offers/store';
import { alertNewOffer } from '@/lib/alert';
import { api } from '@/lib/api';
import { useConnection } from '@/lib/connection';
import { qk } from '@/lib/queryKeys';

const CLOSED_COPY: Record<Extract<RealtimeEvent, { type: 'offer.closed' }>['reason'], string> = {
  ACCEPTED_BY_OTHER: 'This job was just taken by another technician',
  ASSIGNED_MANUALLY: 'This job was assigned to another technician',
  CANCELLED: 'This job was cancelled',
  EXPIRED: 'This job offer has expired',
  WITHDRAWN: 'The office withdrew this job offer',
};

/**
 * Alerts that deserve a toast wherever the technician is. A job offer has its own sheet, so
 * it only refreshes the bell.
 */
const TOAST: Partial<Record<NotificationKind, 'success' | 'info' | 'error'>> = {
  JOB_WITHDRAWN: 'info',
  JOB_CANCELLED: 'info',
  JOB_REWORK: 'error',
  JOB_APPROVED: 'success',
};

/**
 * Events are hints: each one invalidates the queries it could have changed and the
 * fresh state comes from the API. The offer pop-up is the one place a payload is shown.
 */
function handleEvent(event: RealtimeEvent, queryClient: QueryClient): void {
  switch (event.type) {
    case 'offer.created': {
      useOfferQueue.getState().push(event.offer);
      alertNewOffer();
      void queryClient.invalidateQueries({ queryKey: qk.offers });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
      break;
    }
    case 'offer.closed': {
      const wasWaiting = useOfferQueue.getState().remove(event.offerId);
      if (wasWaiting) toast.info(CLOSED_COPY[event.reason]);
      void queryClient.invalidateQueries({ queryKey: qk.offers });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
      break;
    }
    case 'ticket.updated': {
      // Only the assignee hears about a ticket. If its offer is still waiting here and this
      // phone is not the one accepting it, the console handed the job over directly.
      const waiting = useOfferQueue
        .getState()
        .queue.find((queued) => queued.offer.ticketId === event.ticketId);
      if (
        waiting &&
        event.status === 'ASSIGNED' &&
        queryClient.isMutating({ mutationKey: ACCEPT_OFFER_KEY }) === 0
      ) {
        useOfferQueue.getState().remove(waiting.offer.id);
        toast.success(
          `This job was assigned to you. ${waiting.offer.vehicleNumber} is in your open tickets`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: qk.tickets.lists });
      void queryClient.invalidateQueries({ queryKey: qk.tickets.one(event.ticketId) });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
      // A manual assignment or a cancellation also changes which offers are open.
      void queryClient.invalidateQueries({ queryKey: qk.offers });
      break;
    }
    case 'inventory.changed': {
      void queryClient.invalidateQueries({ queryKey: qk.inventory.all });
      break;
    }
    case 'notification.created': {
      const tone = TOAST[event.notification.kind];
      if (tone) toast[tone](event.notification.title);
      void queryClient.invalidateQueries({ queryKey: qk.notifications });
      if (event.notification.ticketId !== null) {
        void queryClient.invalidateQueries({
          queryKey: qk.tickets.one(event.notification.ticketId),
        });
      }
      break;
    }
    case 'review.changed':
    case 'ping':
      break;
  }
}

/** Holds the realtime stream open while signed in and turns its events into refetches. */
export function useRealtime(enabled = true): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let hasBeenOpen = false;
    const { setStream } = useConnection.getState();

    const stop = api.subscribe(
      (event) => {
        if (active) handleEvent(event, queryClient);
      },
      (status) => {
        if (!active) return;
        setStream(status);
        if (status !== 'open') return;
        if (hasBeenOpen) {
          // Back after a drop: anything may have changed while we were not listening.
          void queryClient.invalidateQueries({ queryKey: qk.offers });
          void queryClient.invalidateQueries({ queryKey: qk.notifications });
          void queryClient.invalidateQueries({ queryKey: qk.tickets.all });
          void queryClient.invalidateQueries({ queryKey: qk.inventory.all });
          void queryClient.invalidateQueries({ queryKey: qk.stats });
        }
        hasBeenOpen = true;
      },
    );

    return () => {
      active = false;
      stop();
      setStream('idle');
    };
  }, [enabled, queryClient]);
}
