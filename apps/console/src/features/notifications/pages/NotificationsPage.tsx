import type { Notification } from '@fsm/contract';
import { BellOff, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Page } from '@/components/ui/Page';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { plural } from '@/lib/format';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { NotificationItem } from '../components/NotificationItem';
import {
  notificationTarget,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '../queries';

/** Everything the console told me: new sales, technicians' answers, jobs to review. */
export function NotificationsPage() {
  useDocumentTitle('Notifications');
  const navigate = useNavigate();
  const list = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const unread = list.data?.unread ?? 0;
  const items = (list.data?.items ?? []).filter((item) => !unreadOnly || item.readAt === null);

  const open = (item: Notification) => {
    if (!item.readAt) markRead.mutate(item.id);
    const target = notificationTarget(item);
    if (target) void navigate(target, { state: { fromNotification: true } });
  };

  return (
    <Page
      testId="notifications-page"
      title="Notifications"
      description={unread > 0 ? `${plural(unread, 'unread alert')}.` : 'You are all caught up.'}
      actions={
        <>
          <Button
            onClick={() => setUnreadOnly((value) => !value)}
            aria-pressed={unreadOnly}
            data-testid="notifications-unread-only"
          >
            {unreadOnly ? 'Show all' : 'Unread only'}
          </Button>
          <Button
            variant="primary"
            onClick={() => markAll.mutate()}
            loading={markAll.isPending}
            disabled={unread === 0}
            icon={<CheckCheck size={16} strokeWidth={2} aria-hidden="true" />}
            data-testid="notifications-read-all"
          >
            Mark all read
          </Button>
        </>
      }
    >
      <Card className="mx-auto w-full max-w-3xl overflow-hidden">
        {list.isPending ? (
          <div className="space-y-3 p-5" role="status" aria-label="Loading notifications">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : list.isError ? (
          <ErrorState
            error={list.error}
            title="Could not load your notifications"
            onRetry={() => void list.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title={unreadOnly ? 'No unread alerts' : 'No notifications yet'}
            description="New sales, technicians accepting or rejecting jobs, and jobs ready for review show up here."
          />
        ) : (
          <ul className="divide-y divide-line" data-testid="notifications-list">
            {items.map((item) => (
              <NotificationItem key={item.id} item={item} onOpen={open} />
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
