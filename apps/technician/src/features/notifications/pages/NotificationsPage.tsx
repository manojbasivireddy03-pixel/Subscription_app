import { formatAgo, type Notification, type NotificationKind } from '@fsm/contract';
import clsx from 'clsx';
import {
  Ban,
  BellOff,
  BellRing,
  CheckCheck,
  CircleCheck,
  type LucideIcon,
  RotateCcw,
  UserMinus,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Screen';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { toast } from '@/components/ui/toast';
import { useMyOffers } from '@/features/offers/queries';
import { useOfferQueue } from '@/features/offers/store';
import { paths } from '@/lib/paths';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications } from '../queries';
import { BottomNav } from '@/app/BottomNav';

const LOOK: Partial<Record<NotificationKind, { icon: LucideIcon; tone: string }>> = {
  JOB_OFFERED: { icon: BellRing, tone: 'bg-warning-soft text-warning' },
  JOB_WITHDRAWN: { icon: UserMinus, tone: 'bg-sunken text-ink-soft' },
  JOB_CANCELLED: { icon: Ban, tone: 'bg-sunken text-ink-soft' },
  JOB_REWORK: { icon: RotateCcw, tone: 'bg-danger-soft text-danger' },
  JOB_APPROVED: { icon: CircleCheck, tone: 'bg-success-soft text-success' },
};
const FALLBACK = { icon: BellRing, tone: 'bg-brand-50 text-brand-700' };

/** Kinds whose ticket is still the technician's to open. */
const OPENS_TICKET = new Set<NotificationKind>(['JOB_REWORK', 'JOB_APPROVED', 'JOB_CANCELLED']);

function NotificationRow({
  item,
  onOpen,
}: {
  item: Notification;
  onOpen: (item: Notification) => void;
}) {
  const { icon: Icon, tone } = LOOK[item.kind] ?? FALLBACK;
  const unread = item.readAt === null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        data-testid={`notification-${item.id}`}
        data-kind={item.kind}
        data-unread={unread}
        className={clsx(
          'flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-surface',
          unread ? 'bg-brand-50/60' : 'bg-card',
        )}
      >
        <span
          aria-hidden="true"
          className={clsx('flex size-10 shrink-0 items-center justify-center rounded-full', tone)}
        >
          <Icon size={20} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span
              className={clsx(
                'text-body text-ink',
                unread ? 'font-bold' : 'font-semibold text-ink-soft',
              )}
            >
              {item.title}
            </span>
            {unread && (
              <span
                className="mt-1.5 size-2.5 shrink-0 rounded-full bg-brand-600"
                aria-label="Unread"
              />
            )}
          </span>
          <span className="mt-0.5 block text-label text-ink-soft">{item.body}</span>
          <span className="mt-1 block text-label text-muted">{formatAgo(item.createdAt)}</span>
        </span>
      </button>
    </li>
  );
}

/** Everything the office told this technician: offers, take-backs, reviews, cancellations. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const list = useNotifications();
  const offers = useMyOffers();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const openOffer = useOfferQueue((state) => state.open);
  const items = list.data?.items ?? [];
  const unread = list.data?.unread ?? 0;

  const onOpen = (item: Notification) => {
    if (!item.readAt) markRead.mutate(item.id);
    if (item.kind === 'JOB_OFFERED' && item.ticketId !== null) {
      const offer = offers.data?.items.find((o) => o.ticketId === item.ticketId);
      if (offer) openOffer(offer);
      else toast.info('This job offer is no longer open');
      return;
    }
    if (item.ticketId !== null && OPENS_TICKET.has(item.kind)) {
      navigate(paths.ticket(item.ticketId));
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <PageHeader
        title="Notifications"
        backTo={paths.tickets}
        backLabel="Back to tickets"
        actions={
          unread > 0 ? (
            <Button
              variant="ghost"
              size="md"
              className="px-2.5"
              onClick={() => markAll.mutate()}
              loading={markAll.isPending}
              icon={<CheckCheck size={18} strokeWidth={2} aria-hidden="true" />}
              data-testid="notifications-read-all"
            >
              Mark all read
            </Button>
          ) : undefined
        }
      />
      <main className="flex-1" data-testid="notifications">
        {list.isPending ? (
          <div className="flex flex-col gap-3 p-4" role="status" aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : list.isError ? (
          <ErrorState
            error={list.error}
            what="your notifications"
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<BellOff size={26} strokeWidth={2} />}
            text="No notifications yet. Job offers and review results show up here."
            testId="notifications-empty"
          />
        ) : (
          <ul className="divide-y divide-line border-b border-line">
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </main>
      <BottomNav />
    </div>
  );
}
