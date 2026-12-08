import { useQuery } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

/** Runtime switches from the API (simulator controls, dev OTP, version). Fetched once per launch. */
export function useAppConfig() {
  return useQuery({
    queryKey: qk.config,
    queryFn: () => api.call(routes.config.get),
    staleTime: Infinity,
    gcTime: Infinity,
  });
}
