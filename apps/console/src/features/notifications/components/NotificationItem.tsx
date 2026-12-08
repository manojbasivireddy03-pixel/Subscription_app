import { formatAgo, type Notification, type NotificationKind } from '@fsm/contract';
import clsx from 'clsx';
import {
  Bell,
  CircleCheck,
  ClipboardCheck,
  type LucideIcon,
  Receipt,
  TimerOff,
  UserCheck,
  UserX,
} from 'lucide-react';
import { formatDateTime } from '@/lib/format';

const LOOK: Partial<Record<NotificationKind, { icon: LucideIcon; tone: string }>> = {
  SALE_CREATED: { icon: Receipt, tone: 'bg-brand-50 text-brand-700' },
  OFFER_ACCEPTED: { icon: UserCheck, tone: 'bg-success-soft text-success' },
  OFFER_DECLINED: { icon: UserX, tone: 'bg-danger-soft text-danger' },
  OFFER_EXPIRED: { icon: TimerOff, tone: 'bg-warning-soft text-warning' },
  JOB_SUBMITTED: { icon: ClipboardCheck, tone: 'bg-info-soft text-info' },
  INSTALLATION_DONE: { icon: CircleCheck, tone: 'bg-success-soft text-success' },
};
const FALLBACK = { icon: Bell, tone: 'bg-surface text-ink-soft' };

/** One alert: icon by kind, title, body and age; unread ones are tinted and dotted. */
export function NotificationItem({
  item,
  onOpen,
  compact = false,
  testIdPrefix = 'notification',
}: {
  item: Notification;
  onOpen: (item: Notification) => void;
  /** Tighter padding and a two-line body, for the bell's panel. */
  compact?: boolean;
  testIdPrefix?: string;
}) {
  const { icon: Icon, tone } = LOOK[item.kind] ?? FALLBACK;
  const unread = item.readAt === null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        data-testid={`${testIdPrefix}-${item.id}`}
        data-kind={item.kind}
        data-unread={unread}
        className={clsx(
          'flex w-full items-start gap-3.5 text-left transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none',
          compact ? 'px-4 py-3' : 'px-5 py-3.5',
          unread && 'bg-brand-50/50',
        )}
      >
        <span
          aria-hidden="true"
          className={clsx('flex size-9 shrink-0 items-center justify-center rounded-full', tone)}
        >
          <Icon size={18} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-4">
            <span className={clsx('text-sm text-ink', unread ? 'font-bold' : 'font-semibold')}>
              {item.title}
            </span>
            <span
              className="shrink-0 text-[12px] text-muted tabular-nums"
              title={formatDateTime(item.createdAt)}
            >
              {formatAgo(item.createdAt)}
            </span>
          </span>
          <span
            className={clsx('mt-0.5 text-[13px] text-ink-soft', compact ? 'line-clamp-2' : 'block')}
          >
            {item.body}
          </span>
        </span>
        {unread ? (
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />
        ) : null}
      </button>
    </li>
  );
}
