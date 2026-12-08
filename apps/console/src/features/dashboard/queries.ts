import { useQuery } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

/** Home counters. Also feeds the sidebar badges, so it is kept warm by realtime invalidation. */
export function useDashboardSummary() {
  return useQuery({
    queryKey: queryKeys.dashboard.summary,
    queryFn: () => api.call(routes.dashboard.summary),
    refetchInterval: 60_000,
  });
}
