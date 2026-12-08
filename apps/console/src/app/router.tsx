import type { ComponentType } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { routes } from '@/lib/api';
import { RequireAuth, RequireRole, RequireSimulator } from './guards';
import { NotFoundPage, RouteErrorPage } from './NotFoundPage';
import { Shell } from './Shell';

/** Load a page's code only when its route is first visited. */
function page<M extends Record<K, ComponentType>, K extends string>(
  load: () => Promise<M>,
  name: K,
) {
  return async () => ({ Component: (await load())[name] });
}

function PageFallback() {
  return (
    <div className="space-y-4 p-8" role="status" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/** The console is always hosted under /console/ (see vite.config.ts). */
export const router = createBrowserRouter(
  [
    { path: '/login', element: <LoginPage />, errorElement: <RouteErrorPage /> },
    {
      element: (
        <RequireAuth>
          <Shell />
        </RequireAuth>
      ),
      errorElement: <RouteErrorPage />,
      hydrateFallbackElement: <PageFallback />,
      children: [
        {
          index: true,
          lazy: page(() => import('@/features/dashboard/pages/DashboardPage'), 'DashboardPage'),
        },
        {
          path: 'notifications',
          lazy: page(
            () => import('@/features/notifications/pages/NotificationsPage'),
            'NotificationsPage',
          ),
        },
        {
          path: 'tickets',
          lazy: page(() => import('@/features/tickets/pages/TicketsPage'), 'TicketsPage'),
          children: [
            {
              // Deep link to one ticket: the list stays behind the drawer.
              path: ':ticketId',
              lazy: page(
                () => import('@/features/tickets/components/TicketDrawer'),
                'TicketDrawer',
              ),
            },
          ],
        },
        {
          element: <RequireRole route={routes.tickets.create} what="Raising tickets" />,
          children: [
            {
              path: 'tickets/new',
              lazy: page(
                () => import('@/features/tickets/pages/RaiseTicketPage'),
                'RaiseTicketPage',
              ),
            },
          ],
        },
        {
          element: <RequireRole route={routes.tickets.review} what="The review queue" />,
          children: [
            {
              path: 'reviews',
              lazy: page(
                () => import('@/features/reviews/pages/ReviewQueuePage'),
                'ReviewQueuePage',
              ),
            },
            {
              path: 'reviews/:ticketId',
              lazy: page(() => import('@/features/reviews/pages/ReviewPage'), 'ReviewPage'),
            },
          ],
        },
        {
          element: <RequireRole route={routes.technicians.create} what="Technicians" />,
          children: [
            {
              path: 'technicians',
              lazy: page(
                () => import('@/features/technicians/pages/TechniciansPage'),
                'TechniciansPage',
              ),
            },
          ],
        },
        {
          element: <RequireRole route={routes.stock.models} what="Inventory" />,
          children: [
            {
              path: 'inventory',
              lazy: page(() => import('@/features/inventory/pages/InventoryPage'), 'InventoryPage'),
            },
          ],
        },
        {
          element: <RequireRole route={routes.sales.list} what="Sales" />,
          children: [
            {
              path: 'sales',
              lazy: page(() => import('@/features/sales/pages/SalesPage'), 'SalesPage'),
            },
            {
              path: 'sales/new',
              lazy: page(() => import('@/features/sales/pages/NewSalePage'), 'NewSalePage'),
            },
          ],
        },
        {
          element: <RequireRole route={routes.plans.create} what="Subscription plans" />,
          children: [
            {
              path: 'plans',
              lazy: page(() => import('@/features/plans/pages/PlansPage'), 'PlansPage'),
            },
          ],
        },
        {
          element: <RequireRole route={routes.customerUsers.list} what="Subscription users" />,
          children: [
            {
              path: 'subscription-users',
              lazy: page(
                () => import('@/features/customer-users/pages/CustomerUsersPage'),
                'CustomerUsersPage',
              ),
            },
          ],
        },
        {
          element: <RequireRole route={routes.subscriptions.list} what="Subscriptions" />,
          children: [
            {
              path: 'subscriptions',
              lazy: page(
                () => import('@/features/subscriptions/pages/SubscriptionsPage'),
                'SubscriptionsPage',
              ),
            },
          ],
        },
        {
          element: <RequireRole route={routes.staff.list} what="Staff accounts" />,
          children: [
            {
              path: 'staff',
              lazy: page(() => import('@/features/staff/pages/StaffPage'), 'StaffPage'),
            },
          ],
        },
        {
          element: <RequireSimulator />,
          children: [
            {
              path: 'simulator',
              lazy: page(() => import('@/features/simulator/pages/SimulatorPage'), 'SimulatorPage'),
            },
          ],
        },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ],
  { basename: '/console' },
);
