import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

/**
 * Pending job offers. Kept mounted by the app shell so offers made while the app was
 * closed or offline show up at launch; refetched on realtime events and on reconnect.
 */
export function useMyOffers(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.offers,
    queryFn: () => api.call(routes.me.offers),
    enabled: options.enabled ?? true,
    // Safety net for offers that expire while the stream is quiet.
    refetchInterval: 60_000,
  });
}

/** Lets the realtime handler tell "I am accepting this job" from "it was assigned to me". */
export const ACCEPT_OFFER_KEY = ['offers', 'accept'] as const;

/** Accept a job. First technician wins; a later tap is answered with OFFER_UNAVAILABLE. */
export function useAcceptOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ACCEPT_OFFER_KEY,
    mutationFn: (offerId: string) => api.call(routes.offers.accept, { params: { id: offerId } }),
    onSuccess: (ticket) => {
      queryClient.setQueryData(qk.tickets.detail(ticket.id), ticket);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: qk.offers });
      void queryClient.invalidateQueries({ queryKey: qk.tickets.lists });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
    },
  });
}

/** Reject a job. The reason goes to the office, which picks someone else. */
export function useDeclineOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ offerId, reason }: { offerId: string; reason: string }) =>
      api.call(routes.offers.decline, { params: { id: offerId }, body: { reason } }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: qk.offers });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
    },
  });
}
