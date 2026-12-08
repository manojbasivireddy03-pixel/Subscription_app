import type { RouteInput } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

type CreateStaffInput = RouteInput<typeof routes.staff.create>['body'];
type UpdateStaffInput = RouteInput<typeof routes.staff.update>['body'];
type UpdatePermissionsInput = RouteInput<typeof routes.staff.updatePermissions>['body'];

/** All staff and technicians, including blocked accounts. Admins only. */
export function useStaff() {
  return useQuery({
    queryKey: queryKeys.staff.list,
    queryFn: () => api.call(routes.staff.list),
    select: (data) => data.items,
  });
}

export function useCreateStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateStaffInput) => api.call(routes.staff.create, { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.staff.all });
    },
  });
}

export function useUpdateStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateStaffInput }) =>
      api.call(routes.staff.update, { params: { id }, body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.staff.all });
      void client.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useRolePermissions() {
  return useQuery({
    queryKey: queryKeys.staff.permissions,
    queryFn: () => api.call(routes.staff.permissions),
  });
}

export function useUpdateRolePermissions() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      role,
      body,
    }: {
      role: RouteInput<typeof routes.staff.updatePermissions>['params']['role'];
      body: UpdatePermissionsInput;
    }) => api.call(routes.staff.updatePermissions, { params: { role }, body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.staff.permissions });
      void client.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}
