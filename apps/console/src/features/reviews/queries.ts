import type { RouteInput, TicketDetail, TicketListQuery, TicketSummary } from '@fsm/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTicketList, useTickets } from '@/features/tickets/queries';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type ReviewInput = RouteInput<typeof routes.tickets.review>['body'];

/** One page holds the whole queue in practice; the API caps a page at 100. */
export const REVIEW_QUEUE_QUERY = {
  status: 'IN_REVIEW',
  sort: 'asc',
  page: 1,
  pageSize: 100,
} as const satisfies TicketListQuery;

/** Tickets waiting for an IoT decision. */
export function useReviewQueue(options: { enabled?: boolean } = {}) {
  return useTicketList(REVIEW_QUEUE_QUERY, options);
}

/** When the technician last pressed submit, read from the ticket's timeline. */
export function submittedAt(ticket: TicketDetail): string | null {
  const times = ticket.events
    .filter((event) => event.type === 'SUBMITTED')
    .map((event) => event.createdAt)
    .sort();
  return times[times.length - 1] ?? null;
}

export interface QueueEntry {
  ticket: TicketSummary;
  /** Null while the detail is loading or if the timeline has no submit event. */
  submittedAt: string | null;
  /** False while the submit time is still being fetched. */
  waitingKnown: boolean;
}

/** Above this many tickets the queue stops loading per-ticket timelines for waiting times. */
const WAITING_TIME_LIMIT = 50;

/**
 * The review queue, longest wait first, with each ticket's submit time.
 *
 * The API already returns `status=IN_REVIEW` ordered by submit time, so the order is
 * trusted as-is. The list rows do not carry that time, though, so it is read from each
 * ticket's timeline; those detail responses are then cached for when the reviewer opens one.
 */
export function useOrderedReviewQueue(options: { enabled?: boolean } = {}) {
  const queue = useReviewQueue(options);
  const items = queue.data?.items ?? [];
  const details = useTickets(
    options.enabled === false ? [] : items.slice(0, WAITING_TIME_LIMIT).map((t) => t.id),
  );

  const entries: QueueEntry[] = items.map((ticket, index) => {
    const detail = details[index];
    return {
      ticket,
      submittedAt: detail?.data ? submittedAt(detail.data) : null,
      waitingKnown: detail === undefined || !detail.isPending,
    };
  });

  return {
    entries,
    total: queue.data?.total ?? 0,
    isPending: queue.isPending,
    isError: queue.isError,
    error: queue.error,
    refetch: queue.refetch,
  };
}

export function useReviewTicket(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ReviewInput) => api.call(routes.tickets.review, { params: { id }, body }),
    onSuccess: (ticket) => {
      client.setQueryData(queryKeys.tickets.detail(ticket.id), ticket);
      void client.invalidateQueries({ queryKey: queryKeys.tickets.lists });
      void client.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      void client.invalidateQueries({ queryKey: queryKeys.technicians.all });
      void client.invalidateQueries({ queryKey: queryKeys.devices.all });
    },
  });
}
