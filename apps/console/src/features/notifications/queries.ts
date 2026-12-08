import type { Notification, NotificationList } from '@fsm/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, routes } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';

/** My alerts, newest first, with the unread count for the sidebar badge. */
export function useNotifications() {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () => api.call(routes.notifications.list, { query: { limit: 100 } }),
    // Safety net while the realtime stream is down.
    refetchInterval: 120_000,
  });
}

export function useMarkNotificationRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(routes.notifications.markRead, { params: { id } }),
    onMutate: (id) => {
      client.setQueryData<NotificationList>(queryKeys.notifications, (list) => {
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
    onSettled: () => void client.invalidateQueries({ queryKey: queryKeys.notifications }),
  });
}

export function useMarkAllNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.call(routes.notifications.markAllRead),
    onSettled: () => void client.invalidateQueries({ queryKey: queryKeys.notifications }),
  });
}

/** Where an alert leads: its ticket, else its sale. */
export function notificationTarget(item: Notification): string | null {
  if (item.ticketId !== null) return `/tickets/${item.ticketId}`;
  if (item.saleId !== null) return `/sales?sale=${item.saleId}`;
  return null;
}
