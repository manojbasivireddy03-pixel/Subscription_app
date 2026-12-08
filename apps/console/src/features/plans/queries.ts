import type { RouteInput } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type CreatePlanInput = RouteInput<typeof routes.plans.create>['body'];
type UpdatePlanInput = RouteInput<typeof routes.plans.update>['body'];

/** Every plan for the admin, or only the plans that can be sold. */
export function usePlans({ activeOnly = false }: { activeOnly?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.plans.list(activeOnly),
    queryFn: () => api.call(routes.plans.list, { query: activeOnly ? { activeOnly: 'true' } : {} }),
    select: (data) => data.items,
  });
}

export function useCreatePlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePlanInput) => api.call(routes.plans.create, { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.plans.all });
    },
  });
}

export function useUpdatePlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePlanInput }) =>
      api.call(routes.plans.update, { params: { id }, body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.plans.all });
      void client.invalidateQueries({ queryKey: queryKeys.subscriptions.all });
    },
  });
}
