import type { RouteInput } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type CreateTechnicianInput = RouteInput<typeof routes.technicians.create>['body'];
type UpdateTechnicianInput = RouteInput<typeof routes.technicians.update>['body'];

export function useTechnicians(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.technicians.list,
    queryFn: () => api.call(routes.technicians.list),
    select: (data) => data.items,
    enabled: options.enabled ?? true,
    // Going online or offline has no realtime event of its own, so the roster is kept
    // fresh the same way as the dashboard's "technicians online" counter.
    refetchInterval: 60_000,
  });
}

/** Every technician, blocked ones included, for the admin's Technicians page. */
export function useTechnicianRoster() {
  return useQuery({
    queryKey: queryKeys.technicians.roster,
    queryFn: () => api.call(routes.technicians.list, { query: { includeBlocked: 'true' } }),
    select: (data) => data.items,
    refetchInterval: 60_000,
  });
}

export function useUpdateTechnician() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateTechnicianInput }) =>
      api.call(routes.technicians.update, { params: { id }, body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.technicians.all });
      void client.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      void client.invalidateQueries({ queryKey: queryKeys.staff.all });
    },
  });
}

/** The admin sets a technician's password for email sign-in. */
export function useSetTechnicianPassword() {
  return useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api.call(routes.technicians.setPassword, { params: { id }, body: { password } }),
  });
}

export function useCreateTechnician() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTechnicianInput) => api.call(routes.technicians.create, { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.technicians.all });
      void client.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      void client.invalidateQueries({ queryKey: queryKeys.staff.all });
    },
  });
}
