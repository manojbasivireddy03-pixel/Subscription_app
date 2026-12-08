import type { NotificationList } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

/** My alerts, newest first, with the unread count for the bell. Refetched on realtime events. */
export function useNotifications(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.notifications,
    queryFn: () => api.call(routes.notifications.list, { query: { limit: 50 } }),
    enabled: options.enabled ?? true,
    // Safety net while the stream is down.
    refetchInterval: 120_000,
  });
}

/** Marks one alert read, updating the list in place so the dot goes at once. */
export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(routes.notifications.markRead, { params: { id } }),
    onMutate: (id) => {
      queryClient.setQueryData<NotificationList>(qk.notifications, (list) => {
        if (!list) return list;
        const target = list.items.find((item) => item.id === id);
        if (!target || target.readAt) return list;
        return {
          unread: Math.max(0, list.unread - 1),
          items: list.items.map((item) =>
            item.id === id ? { ...item, readAt: new Date().toISOString() } : item,
          ),
        };
      });
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: qk.notifications }),
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.call(routes.notifications.markAllRead),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: qk.notifications }),
  });
}
