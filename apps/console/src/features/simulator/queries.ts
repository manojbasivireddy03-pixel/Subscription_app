import type { SimulatorPatch } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

/** Simulated state of one device. Polls so changes made from the technician app show up. */
export function useSimulatedDevice(identifier: string | null) {
  return useQuery({
    queryKey: queryKeys.simulator.device(identifier ?? ''),
    queryFn: () => api.call(routes.simulator.get, { params: { identifier: identifier ?? '' } }),
    enabled: identifier !== null,
    refetchInterval: 10_000,
    staleTime: 2_000,
  });
}

export function usePatchSimulatedDevice(identifier: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.simulator.device(identifier),
    onError: () => {
      void client.invalidateQueries({ queryKey: queryKeys.simulator.device(identifier) });
    },
    mutationFn: (patch: SimulatorPatch) =>
      api.call(routes.simulator.patch, { params: { identifier }, body: patch }),
    onSuccess: (health) => {
      // Several switches can be in flight at once; only the last answer is the full picture.
      if (client.isMutating({ mutationKey: queryKeys.simulator.device(identifier) }) <= 1) {
        client.setQueryData(queryKeys.simulator.device(identifier), health);
      }
      // Device health shown on tickets reads the same simulated device.
      void client.invalidateQueries({
        queryKey: queryKeys.tickets.details,
        predicate: (query) => query.queryKey[3] === 'device-health',
      });
    },
  });
}
