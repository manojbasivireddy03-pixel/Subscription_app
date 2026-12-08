import type { RouteInput, SaleListQuery } from '@fsm/contract';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type CreateSaleInput = RouteInput<typeof routes.sales.create>['body'];
type UpdatePaymentInput = RouteInput<typeof routes.sales.updatePayment>['body'];

export function useSales(query: SaleListQuery) {
  return useQuery({
    queryKey: queryKeys.sales.list(query),
    queryFn: () => api.call(routes.sales.list, { query }),
    placeholderData: keepPreviousData,
  });
}

export function useSale(id: number | null) {
  return useQuery({
    queryKey: queryKeys.sales.detail(id ?? 0),
    queryFn: () => api.call(routes.sales.get, { params: { id: id ?? 0 } }),
    enabled: id !== null,
  });
}

/** Customers matching the search, for picking an existing one on a new sale. */
export function useCustomerSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.customers.search(q),
    queryFn: () => api.call(routes.customers.list, { query: q ? { q } : {} }),
    select: (data) => data.items,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useCreateSale() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSaleInput) => api.call(routes.sales.create, { body }),
    onSuccess: () => {
      for (const key of [
        queryKeys.sales.all,
        queryKeys.customers.all,
        queryKeys.subscriptions.all,
        queryKeys.plans.all,
        queryKeys.tickets.all,
        queryKeys.dashboard.all,
      ]) {
        void client.invalidateQueries({ queryKey: key });
      }
    },
  });
}

export function useUpdatePayment() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: UpdatePaymentInput }) =>
      api.call(routes.sales.updatePayment, { params: { id }, body }),
    onSuccess: (sale) => {
      client.setQueryData(queryKeys.sales.detail(sale.id), sale);
      void client.invalidateQueries({ queryKey: queryKeys.sales.all });
    },
  });
}
