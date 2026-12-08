import type { CurrentUser } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import { useSession } from '@/lib/session';

/** The signed-in technician, fresh from the API. Also refreshes the stored profile. */
export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      const user = await api.call(routes.auth.me);
      useSession.getState().setUser(user);
      return user;
    },
    initialData: () => useSession.getState().user ?? undefined,
    initialDataUpdatedAt: 0,
  });
}

/** Counters for the Account tab. */
export function useMyStats() {
  return useQuery({
    queryKey: qk.stats,
    queryFn: () => api.call(routes.me.stats),
  });
}

/** Go online or offline for job offers. The switch moves at once and rolls back on failure. */
export function useSetAvailability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (isOnline: boolean) => api.call(routes.me.setAvailability, { body: { isOnline } }),
    onMutate: async (isOnline) => {
      await queryClient.cancelQueries({ queryKey: qk.me });
      const previous = queryClient.getQueryData<CurrentUser>(qk.me);
      if (previous) queryClient.setQueryData<CurrentUser>(qk.me, { ...previous, isOnline });
      return { previous };
    },
    onError: (_error, _isOnline, context) => {
      if (context?.previous) queryClient.setQueryData<CurrentUser>(qk.me, context.previous);
    },
    onSuccess: (user) => {
      queryClient.setQueryData<CurrentUser>(qk.me, user);
      useSession.getState().setUser(user);
      // Going online makes the API offer every open job in the city.
      void queryClient.invalidateQueries({ queryKey: qk.offers });
      void queryClient.invalidateQueries({ queryKey: qk.stats });
    },
  });
}
