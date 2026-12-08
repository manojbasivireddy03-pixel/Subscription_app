import clsx from 'clsx';
import { CircleUser, ClipboardList, Package, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useMyOffers } from '@/features/offers/queries';
import { useHasPermission } from '@/lib/permissions';
import { paths } from '@/lib/paths';

interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
  testId: string;
}

const TABS: Tab[] = [
  { to: paths.tickets, label: 'Tickets', icon: ClipboardList, testId: 'nav-tickets' },
  { to: paths.inventory, label: 'Inventory', icon: Package, testId: 'nav-inventory' },
  { to: paths.account, label: 'Account', icon: CircleUser, testId: 'nav-account' },
];

/** Tickets, Inventory, Account. The active tab is brand-coloured with a filled indicator. */
export function BottomNav() {
  const canWork = useHasPermission('field.jobs');
  const canUseInventory = useHasPermission('field.inventory');
  const canUseAccount = useHasPermission('field.account');
  const pendingOffers = useMyOffers({ enabled: canWork }).data?.items.length ?? 0;
  const tabs = TABS.filter(({ to }) =>
    to === paths.tickets ? canWork : to === paths.inventory ? canUseInventory : canUseAccount,
  );
  return (
    <nav
      aria-label="Main"
      className="sticky bottom-0 z-20 mt-auto border-t border-line bg-card pb-safe-0"
    >
      <ul className="flex">
        {tabs.map(({ to, label, icon: Icon, testId }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end
              data-testid={testId}
              className={({ isActive }) =>
                clsx(
                  'flex min-h-16 flex-col items-center justify-center gap-0.5 text-label font-semibold',
                  isActive ? 'text-brand-700' : 'text-muted',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={clsx(
                      'relative flex h-8 w-16 items-center justify-center rounded-full transition-colors',
                      isActive && 'bg-brand-100',
                    )}
                  >
                    <Icon size={24} strokeWidth={2} aria-hidden="true" />
                    {to === paths.tickets && pendingOffers > 0 && (
                      <span
                        data-testid="nav-offers-badge"
                        className="id-text absolute -top-1 right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-xs font-bold text-white"
                      >
                        <span className="sr-only">Available jobs: </span>
                        {pendingOffers}
                      </span>
                    )}
                  </span>
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
