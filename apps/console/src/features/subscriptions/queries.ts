import type { RouteInput, SubscriptionListQuery } from '@fsm/contract';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type ExtendInput = RouteInput<typeof routes.subscriptions.extend>['body'];
type CancelInput = RouteInput<typeof routes.subscriptions.cancel>['body'];

export function useSubscriptions(query: SubscriptionListQuery) {
  return useQuery({
    queryKey: queryKeys.subscriptions.list(query),
    queryFn: () => api.call(routes.subscriptions.list, { query }),
    placeholderData: keepPreviousData,
  });
}

/** A subscription changed: its lists, its sale and the seat counts may all read differently. */
function useInvalidate() {
  const client = useQueryClient();
  return () => {
    for (const key of [
      queryKeys.subscriptions.all,
      queryKeys.sales.all,
      queryKeys.customerUsers.all,
    ]) {
      void client.invalidateQueries({ queryKey: key });
    }
  };
}

export function useExtendSubscription() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ExtendInput }) =>
      api.call(routes.subscriptions.extend, { params: { id }, body }),
    onSuccess: invalidate,
  });
}

export function useMakeLifetime() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api.call(routes.subscriptions.makeLifetime, { params: { id } }),
    onSuccess: invalidate,
  });
}

export function useCancelSubscription() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CancelInput }) =>
      api.call(routes.subscriptions.cancel, { params: { id }, body }),
    onSuccess: invalidate,
  });
}
