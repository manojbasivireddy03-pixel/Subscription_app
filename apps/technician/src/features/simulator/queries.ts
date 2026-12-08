import type { SimulatorPatch } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

/** State of a simulated device. Only reachable when /config says `simulatorControls: all`. */
export function useSimulatedDevice(identifier: string | null, enabled: boolean) {
  return useQuery({
    queryKey: qk.simulator.device(identifier ?? ''),
    queryFn: () => api.call(routes.simulator.get, { params: { identifier: identifier ?? '' } }),
    enabled: enabled && identifier !== null,
    staleTime: 0,
    refetchInterval: enabled ? 5000 : false,
  });
}

/** Flip simulated device state. The ticket's live readings are re-read straight after. */
export function usePatchSimulatedDevice(identifier: string, ticketId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SimulatorPatch) =>
      api.call(routes.simulator.patch, { params: { identifier }, body: patch }),
    onSuccess: (health) => {
      queryClient.setQueryData(qk.simulator.device(identifier), health);
      void queryClient.invalidateQueries({ queryKey: qk.tickets.health(ticketId) });
    },
  });
}
