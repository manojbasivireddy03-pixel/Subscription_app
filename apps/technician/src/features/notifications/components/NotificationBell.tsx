import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';
import { paths } from '@/lib/paths';
import { useNotifications } from '../queries';

/** The bell in the app bar. The badge counts unread alerts; it disappears at zero. */
export function NotificationBell() {
  const unread = useNotifications().data?.unread ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  return (
    <Link
      to={paths.notifications}
      aria-label={label}
      data-testid="notification-bell"
      data-unread={unread}
      className="relative flex size-12 shrink-0 items-center justify-center rounded-full text-white active:bg-white/10"
    >
      <Bell size={22} strokeWidth={2} aria-hidden="true" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="id-text absolute top-1.5 right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold text-white ring-2 ring-chrome"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
