import type { RouteInput } from '@fsm/contract';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { useSession } from '@/lib/session';

type LoginInput = RouteInput<typeof routes.auth.login>['body'];
type ChangePasswordInput = RouteInput<typeof routes.auth.changePassword>['body'];

export function useLogin() {
  return useMutation({
    mutationFn: (body: LoginInput) => api.call(routes.auth.login, { body }),
  });
}

/** Re-reads the signed-in user so a stale stored profile (name, role) is corrected on load. */
export function useMe() {
  const token = useSession((state) => state.token);
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api.call(routes.auth.me),
    enabled: token !== null,
    staleTime: 5 * 60_000,
  });
}

/** Replace the signed-in user's own password. The session carries on unchanged. */
export function useChangePassword() {
  return useMutation({
    mutationFn: (body: ChangePasswordInput) => api.call(routes.auth.changePassword, { body }),
  });
}
