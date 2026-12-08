import type { RouteInput } from '@fsm/contract';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { type DeviceListFilters, queryKeys } from '@/lib/queryKeys';

type ItemModelBody = RouteInput<typeof routes.stock.createModel>['body'];
type UpdateItemModelBody = RouteInput<typeof routes.stock.updateModel>['body'];
type ReceiveStockBody = RouteInput<typeof routes.stock.receive>['body'];

export function useDevices(filters: DeviceListFilters) {
  return useQuery({
    queryKey: queryKeys.devices.list(filters),
    queryFn: () => api.call(routes.devices.list, { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useItemModels(q?: string) {
  return useQuery({
    queryKey: queryKeys.stock.models(q),
    queryFn: () => api.call(routes.stock.models, q ? { query: { q } } : undefined),
  });
}

function useInvalidateStock() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: queryKeys.stock.all });
    void client.invalidateQueries({ queryKey: queryKeys.devices.all });
    void client.invalidateQueries({ queryKey: queryKeys.technicians.all });
    void client.invalidateQueries({ queryKey: queryKeys.dashboard.all });
  };
}

export function useCreateItemModel() {
  const invalidate = useInvalidateStock();
  return useMutation({
    mutationFn: (body: ItemModelBody) => api.call(routes.stock.createModel, { body }),
    onSuccess: invalidate,
  });
}

export function useUpdateItemModel() {
  const invalidate = useInvalidateStock();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateItemModelBody }) =>
      api.call(routes.stock.updateModel, { params: { id }, body }),
    onSuccess: invalidate,
  });
}

export function useDeleteItemModel() {
  const invalidate = useInvalidateStock();
  return useMutation({
    mutationFn: (id: string) => api.call(routes.stock.deleteModel, { params: { id } }),
    onSuccess: invalidate,
  });
}

export function useReceiveStock() {
  const invalidate = useInvalidateStock();
  return useMutation({
    mutationFn: (body: ReceiveStockBody) => api.call(routes.stock.receive, { body }),
    onSuccess: invalidate,
  });
}

/** Issue a device to a technician, or return it to stock with `technicianId: null`. */
export function useAssignDevice() {
  const invalidate = useInvalidateStock();
  return useMutation({
    mutationFn: (input: { deviceId: string; technicianId: string | null }) =>
      api.call(routes.devices.assign, {
        params: { id: input.deviceId },
        body: { technicianId: input.technicianId },
      }),
    onSuccess: invalidate,
  });
}
