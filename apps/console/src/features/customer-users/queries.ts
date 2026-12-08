import type { CustomerUserListQuery, RouteInput } from '@fsm/contract';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type CreateInput = RouteInput<typeof routes.customerUsers.create>['body'];
type UpdateInput = RouteInput<typeof routes.customerUsers.update>['body'];

export function useCustomerUsers(query: CustomerUserListQuery) {
  return useQuery({
    queryKey: queryKeys.customerUsers.list(query),
    queryFn: () => api.call(routes.customerUsers.list, { query }),
    placeholderData: keepPreviousData,
  });
}

/** Every customer, by name, for the customer pickers. */
export function useCustomerOptions() {
  return useQuery({
    queryKey: queryKeys.customers.options,
    queryFn: () => api.call(routes.customers.list, { query: { limit: 500 } }),
    select: (data) => data.items,
  });
}

export function useSeats(customerId: string | null) {
  return useQuery({
    queryKey: queryKeys.customerUsers.seats(customerId ?? ''),
    queryFn: () => api.call(routes.customerUsers.seats, { params: { id: customerId ?? '' } }),
    enabled: Boolean(customerId),
  });
}

function useInvalidate() {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: queryKeys.customerUsers.all });
}

export function useCreateCustomerUser() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: CreateInput) => api.call(routes.customerUsers.create, { body }),
    onSuccess: invalidate,
  });
}

export function useUpdateCustomerUser() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateInput }) =>
      api.call(routes.customerUsers.update, { params: { id }, body }),
    onSuccess: invalidate,
  });
}
