import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

export type InventoryBucket = 'held' | 'lost';

/**
 * Devices the technician holds, or has reported lost. One request per bucket; the type
 * chips filter that list on the phone so switching between them is instant.
 */
export function useMyInventory(bucket: InventoryBucket) {
  return useQuery({
    queryKey: qk.inventory.bucket(bucket),
    queryFn: () => api.call(routes.me.inventory, { query: { bucket } }),
  });
}

function useInventoryMutation<TInput>(mutationFn: (input: TInput) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.inventory.all });
    },
  });
}

/** Pull a device from warehouse stock into my inventory by its IMEI or serial number. */
export function useClaimDevice() {
  return useInventoryMutation((identifier: string) =>
    api.call(routes.me.claimDevice, { body: { identifier } }),
  );
}

export function useReportLost() {
  return useInventoryMutation((deviceId: string) =>
    api.call(routes.me.reportLost, { params: { id: deviceId } }),
  );
}

export function useReportFound() {
  return useInventoryMutation((deviceId: string) =>
    api.call(routes.me.reportFound, { params: { id: deviceId } }),
  );
}
