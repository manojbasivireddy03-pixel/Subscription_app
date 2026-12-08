import type { Notification } from '@fsm/contract';
import clsx from 'clsx';
import { ArrowRight, Bell, BellOff, CheckCheck } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  notificationTarget,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '../queries';
import { NotificationItem } from './NotificationItem';

const WIDTH = 384;
const SHOWN = 6;

/**
 * The bell in the top bar: unread count on it, a short ring when a new alert arrives, and a
 * panel with the latest alerts that drops down under it.
 */
export function NotificationBell() {
  const list = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [ringing, setRinging] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const unread = list.data?.unread ?? 0;
  const items = (list.data?.items ?? []).slice(0, SHOWN);

  // Ring once each time the unread count goes up, not on the first load.
  const lastUnread = useRef<number | null>(null);
  useEffect(() => {
    if (list.data === undefined) return;
    const before = lastUnread.current;
    lastUnread.current = unread;
    if (before === null || unread <= before) return;
    setRinging(true);
    const timer = window.setTimeout(() => setRinging(false), 1200);
    return () => window.clearTimeout(timer);
  }, [list.data, unread]);

  // Moving to another page closes the panel.
  useEffect(() => setOpen(false), [location.pathname, location.search]);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const rect = button.current.getBoundingClientRect();
    const left = Math.min(rect.right + 8 - WIDTH, window.innerWidth - WIDTH - 8);
    setPosition({ top: rect.bottom + 10, left: Math.max(8, left) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const openItem = (item: Notification) => {
    if (!item.readAt) markRead.mutate(item.id);
    setOpen(false);
    const target = notificationTarget(item);
    if (target) void navigate(target, { state: { fromNotification: true } });
  };

  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        data-testid="notification-bell"
        className={clsx(
          'relative flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors',
          open
            ? 'border-brand-200 bg-brand-50 text-brand-700'
            : 'border-line bg-card text-ink-soft hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700',
        )}
      >
        <Bell
          size={21}
          strokeWidth={2}
          aria-hidden="true"
          className={clsx(ringing && 'animate-bell-ring')}
        />
        {unread > 0 ? (
          <span
            data-testid="nav-unread-count"
            data-count={unread}
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] leading-none font-bold text-white tabular-nums ring-2 ring-card"
          >
            {unread > 99 ? '99+' : unread}
            {ringing ? (
              <span className="absolute inset-0 animate-ping rounded-full bg-danger/60" />
            ) : null}
          </span>
        ) : null}
      </button>

      {open
        ? createPortal(
            <div
              ref={panel}
              id={panelId}
              role="dialog"
              aria-label="Notifications"
              data-testid="notification-panel"
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: WIDTH,
                visibility: position ? 'visible' : 'hidden',
              }}
              className="fixed z-50 flex max-h-[min(560px,calc(100vh-88px))] animate-pop-in flex-col overflow-hidden rounded-card border border-line bg-card shadow-lg"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
                <div>
                  <p className="text-[15px] font-bold text-ink">Notifications</p>
                  <p className="text-[12px] text-muted">
                    {unread > 0 ? `${unread} unread` : 'You are all caught up'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => markAll.mutate()}
                  disabled={unread === 0 || markAll.isPending}
                  data-testid="notification-panel-read-all"
                  className="inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[13px] font-semibold text-brand-700 transition-colors hover:bg-brand-50 disabled:pointer-events-none disabled:text-muted"
                >
                  <CheckCheck size={15} strokeWidth={2} aria-hidden="true" />
                  Mark all read
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto">
                {list.isPending ? (
                  <div className="space-y-3 p-4" role="status" aria-label="Loading notifications">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} className="h-12 w-full" />
                    ))}
                  </div>
                ) : list.isError ? (
                  <p className="px-4 py-8 text-center text-sm text-muted">
                    Could not load your notifications.{' '}
                    <button
                      type="button"
                      onClick={() => void list.refetch()}
                      className="font-semibold text-brand-700 underline-offset-2 hover:underline"
                    >
                      Try again
                    </button>
                  </p>
                ) : items.length === 0 ? (
                  <div className="flex flex-col items-center px-6 py-10 text-center">
                    <span className="flex size-11 items-center justify-center rounded-full bg-surface text-muted">
                      <BellOff size={20} strokeWidth={2} aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-sm font-semibold text-ink">No notifications yet</p>
                    <p className="mt-1 text-[13px] text-muted">
                      New sales and technicians' answers show up here.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {items.map((item) => (
                      <NotificationItem
                        key={item.id}
                        item={item}
                        onOpen={openItem}
                        compact
                        testIdPrefix="panel-notification"
                      />
                    ))}
                  </ul>
                )}
              </div>

              <Link
                to="/notifications"
                onClick={() => setOpen(false)}
                data-testid="notification-panel-see-all"
                className="flex shrink-0 items-center justify-center gap-1.5 border-t border-line px-4 py-3 text-[13px] font-semibold text-brand-700 transition-colors hover:bg-surface"
              >
                See all notifications
                <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
