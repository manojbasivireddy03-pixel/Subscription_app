import { useQuery } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

/** Runtime switches: whether the simulator is active and whether demo sign-in is offered. */
export function useConfig() {
  return useQuery({
    queryKey: queryKeys.config,
    queryFn: () => api.call(routes.config.get),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/**
 * Whether the simulator page and its links are offered. The API decides who may use the
 * simulator routes (`SIMULATOR_CONTROLS`); every console user is staff, so anything but
 * "off" includes them.
 */
export function useSimulatorAvailable(): { isPending: boolean; available: boolean } {
  const config = useConfig();
  const controls = config.data?.simulatorControls ?? 'off';
  return { isPending: config.isPending, available: controls !== 'off' };
}
