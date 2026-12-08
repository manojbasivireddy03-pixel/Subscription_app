import type { RouteInput, TicketDetail, TicketListQuery } from '@fsm/contract';
import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type CreateTicketInput = RouteInput<typeof routes.tickets.create>['body'];

export function useTicketList(query: TicketListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.tickets.list(query),
    queryFn: () => api.call(routes.tickets.list, { query }),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

function ticketQuery(id: number) {
  return {
    queryKey: queryKeys.tickets.detail(id),
    queryFn: () => api.call(routes.tickets.get, { params: { id } }),
  };
}

export function useTicket(id: number | null) {
  return useQuery({
    ...ticketQuery(id ?? 0),
    enabled: id !== null,
  });
}

/** Details for several tickets at once (rows that need a field the list does not carry). */
export function useTickets(ids: number[]) {
  return useQueries({ queries: ids.map((id) => ({ ...ticketQuery(id), staleTime: 30_000 })) });
}

export function useTicketOffers(id: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.tickets.offers(id),
    queryFn: () => api.call(routes.tickets.offers, { params: { id } }),
    enabled,
  });
}

/**
 * Live telemetry of the tracker bound to a ticket. `live` polls so a reviewer sees
 * the device change state without pressing refresh.
 */
export function useTicketDeviceHealth(
  id: number,
  options: { enabled?: boolean; live?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.tickets.deviceHealth(id),
    queryFn: () => api.call(routes.tickets.deviceHealth, { params: { id } }),
    enabled: options.enabled ?? true,
    refetchInterval: options.live ? 15_000 : false,
    staleTime: 5_000,
  });
}

/** After any change to a ticket: trust the returned detail, refresh everything derived from it. */
function settleTicket(client: QueryClient, ticket: TicketDetail) {
  client.setQueryData(queryKeys.tickets.detail(ticket.id), ticket);
  void client.invalidateQueries({ queryKey: queryKeys.tickets.lists });
  void client.invalidateQueries({ queryKey: queryKeys.tickets.offers(ticket.id) });
  void client.invalidateQueries({ queryKey: queryKeys.dashboard.all });
  void client.invalidateQueries({ queryKey: queryKeys.technicians.all });
}

export function useCreateTicket() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTicketInput) => api.call(routes.tickets.create, { body }),
    onSuccess: (ticket) => settleTicket(client, ticket),
  });
}

export function useRebroadcastTicket(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.call(routes.tickets.rebroadcast, { params: { id } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.tickets.detail(id) });
    },
  });
}

export function useAssignTicket(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (technicianId: string) =>
      api.call(routes.tickets.assign, { params: { id }, body: { technicianId } }),
    onSuccess: (ticket) => settleTicket(client, ticket),
  });
}

/** Offer several tickets (every vehicle of a sale) to one technician. */
export function useBulkAssignTickets() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { ticketIds: number[]; technicianId: string }) =>
      api.call(routes.tickets.bulkAssign, { body }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.tickets.all });
      void client.invalidateQueries({ queryKey: queryKeys.sales.all });
      void client.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      void client.invalidateQueries({ queryKey: queryKeys.technicians.all });
    },
  });
}

export function useCancelTicket(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) =>
      api.call(routes.tickets.cancel, { params: { id }, body: { reason } }),
    onSuccess: (ticket) => settleTicket(client, ticket),
  });
}
