import { brand } from '@fsm/brand';
import logoUrl from '@fsm/brand/logo-on-dark.png';
import clsx from 'clsx';
import {
  Boxes,
  CalendarClock,
  ClipboardCheck,
  Gem,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Receipt,
  ShieldCheck,
  Ticket,
  UserCog,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useDashboardSummary } from '@/features/dashboard/queries';
import { routes } from '@/lib/api';
import { useCan } from '@/lib/permissions';
import { useSession } from '@/lib/session';
import { RealtimeIndicator } from './RealtimeIndicator';

interface NavItem {
  name: string;
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: ReactNode;
}

function NavBadge({
  count,
  label,
  testId,
  showLabel = false,
}: {
  count: number | undefined;
  /** What is being counted, e.g. "unclaimed". */
  label: string;
  testId: string;
  showLabel?: boolean;
}) {
  if (!count) return null;
  return (
    <span
      data-testid={testId}
      data-count={count}
      aria-label={`${count} ${label}`}
      title={`${count} ${label}`}
      className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-warning-soft px-1.5 text-xs font-bold text-warning tabular-nums"
    >
      {count}
      {showLabel ? <span className="ml-1 font-semibold">{label}</span> : null}
    </span>
  );
}

export function Sidebar() {
  const signOut = useSession((state) => state.signOut);
  const summary = useDashboardSummary();
  const canDispatch = useCan(routes.tickets.assign);
  const canReview = useCan(routes.tickets.review);
  const canManageStaff = useCan(routes.staff.list);
  const canSell = useCan(routes.sales.list);
  const canManagePlans = useCan(routes.plans.create);
  const canSeeSubscriptions = useCan(routes.subscriptions.list);
  const canManageCustomerUsers = useCan(routes.customerUsers.list);
  const canViewTechnicians = useCan(routes.technicians.list);
  const canManageInventory = useCan(routes.stock.models);

  const items: NavItem[] = [
    { name: 'dashboard', to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    {
      name: 'tickets',
      to: '/tickets',
      label: 'Tickets',
      icon: Ticket,
      // Admins see what is waiting for them; everyone else what is waiting for a technician.
      badge: canDispatch ? (
        <NavBadge
          count={summary.data?.awaitingDispatch}
          label="to assign"
          showLabel
          testId="nav-dispatch-count"
        />
      ) : (
        <NavBadge
          count={summary.data?.unclaimed}
          label="unclaimed"
          showLabel
          testId="nav-unclaimed-count"
        />
      ),
    },
    ...(canReview
      ? [
          {
            name: 'reviews',
            to: '/reviews',
            label: 'Review queue',
            icon: ClipboardCheck,
            badge: (
              <NavBadge
                count={summary.data?.inReview}
                label="waiting for review"
                testId="nav-review-count"
              />
            ),
          },
        ]
      : []),
    ...(canSell ? [{ name: 'sales', to: '/sales', label: 'Sales', icon: Receipt }] : []),
    ...(canManagePlans
      ? [{ name: 'plans', to: '/plans', label: 'Subscription plans', icon: Gem }]
      : []),
    ...(canManageCustomerUsers
      ? [
          {
            name: 'subscription-users',
            to: '/subscription-users',
            label: 'Subscription users',
            icon: UserCog,
          },
        ]
      : []),
    ...(canSeeSubscriptions
      ? [
          {
            name: 'subscriptions',
            to: '/subscriptions',
            label: 'Purchases & renewals',
            icon: CalendarClock,
          },
        ]
      : []),
    ...(canViewTechnicians
      ? [{ name: 'technicians', to: '/technicians', label: 'Technicians', icon: Users }]
      : []),
    ...(canManageInventory
      ? [{ name: 'inventory', to: '/inventory', label: 'Inventory', icon: Boxes }]
      : []),
    ...(canManageStaff ? [{ name: 'staff', to: '/staff', label: 'Staff', icon: ShieldCheck }] : []),
  ];

  return (
    <aside className="flex h-full min-h-0 w-60 shrink-0 flex-col border-r border-chrome-line bg-chrome text-white">
      <div className="px-5 pt-6 pb-5">
        <img src={logoUrl} alt={brand.name} className="h-8 w-auto" />
        <p className="mt-2 text-[11px] font-bold tracking-[0.16em] text-white/45 uppercase">
          Operations console
        </p>
      </div>

      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <ul className="space-y-1">
          {items.map((item) => (
            <li key={item.name}>
              <NavLink
                to={item.to}
                end={item.end ?? false}
                data-testid={`nav-${item.name}`}
                className={({ isActive }) =>
                  clsx(
                    'group relative flex h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold transition-colors focus-visible:outline-brand-500',
                    isActive
                      ? 'bg-brand-500/12 text-white before:absolute before:inset-y-2 before:-left-3 before:w-1 before:rounded-r-full before:bg-brand-500 [&_svg]:text-brand-500'
                      : 'text-white/68 hover:bg-white/6 hover:text-white',
                  )
                }
              >
                <item.icon size={24} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{item.label}</span>
                {item.badge}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="space-y-1 border-t border-chrome-line px-3 pt-3 pb-4">
        <div className="px-2 pb-2">
          <RealtimeIndicator />
        </div>
        <button
          type="button"
          onClick={signOut}
          data-testid="sign-out"
          className="flex h-11 w-full items-center gap-3 rounded-control bg-brand-500 px-3 text-sm font-semibold text-white transition-colors hover:bg-brand-400 focus-visible:outline-white [&_svg]:text-white"
        >
          <LogOut size={22} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
