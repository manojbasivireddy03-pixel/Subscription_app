import type { MyTicketsQuery } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

/** The technician's open or closed tickets, filtered and sorted by the API. */
export function useMyTickets(query: MyTicketsQuery) {
  return useQuery({
    queryKey: qk.tickets.list(query),
    queryFn: () => api.call(routes.me.tickets, { query }),
    // Keep the previous page of results on screen while a search or sort refetches,
    // but never show open tickets under the Closed tab (or the other way round).
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2].bucket === query.bucket ? previous : undefined,
  });
}

/** One ticket with its workflows, photos and review. Assignee only. */
export function useTicket(id: number | null) {
  return useQuery({
    queryKey: qk.tickets.detail(id ?? -1),
    queryFn: () => api.call(routes.tickets.get, { params: { id: id ?? -1 } }),
    enabled: id !== null,
  });
}

/** Send the finished job to the IoT team. The ticket becomes read-only. */
export function useSubmitTicket(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.call(routes.tickets.submit, { params: { id } }),
    onSuccess: (ticket) => {
      queryClient.setQueryData(qk.tickets.detail(id), ticket);
      void queryClient.invalidateQueries({ queryKey: qk.tickets.lists });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
    },
  });
}
