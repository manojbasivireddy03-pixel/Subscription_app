import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AccountPage } from '@/features/account/pages/AccountPage';
import { ForgotPasswordPage } from '@/features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { NotificationsPage } from '@/features/notifications/pages/NotificationsPage';
import { ResetPasswordPage } from '@/features/auth/pages/ResetPasswordPage';
import { InventoryPage } from '@/features/inventory/pages/InventoryPage';
import { TicketDetailPage } from '@/features/tickets/pages/TicketDetailPage';
import { TicketsPage } from '@/features/tickets/pages/TicketsPage';
import { StepPage } from '@/features/workflow/pages/StepPage';
import { SuccessPage } from '@/features/workflow/pages/SuccessPage';
import { WorkflowCapturedPage } from '@/features/workflow/pages/WorkflowCapturedPage';
import { paths } from '@/lib/paths';
import { AuthGuard } from './AuthGuard';
import { RouteError } from './ErrorBoundary';
import { NotFoundPage } from './NotFoundPage';
import { RequirePermission } from './RequirePermission';
import { RootLayout } from './RootLayout';
import { TabLayout } from './TabLayout';

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      { path: paths.login, element: <LoginPage /> },
      { path: paths.resetPassword, element: <ResetPasswordPage /> },
      { path: paths.forgotPassword, element: <ForgotPasswordPage /> },
      {
        element: <AuthGuard />,
        children: [
          { path: '/', element: <Navigate to={paths.tickets} replace /> },
          {
            element: <TabLayout />,
            children: [
              {
                path: paths.tickets,
                element: (
                  <RequirePermission scope="field.jobs">
                    <TicketsPage />
                  </RequirePermission>
                ),
              },
              {
                path: paths.inventory,
                element: (
                  <RequirePermission scope="field.inventory">
                    <InventoryPage />
                  </RequirePermission>
                ),
              },
              {
                path: paths.account,
                element: (
                  <RequirePermission scope="field.account">
                    <AccountPage />
                  </RequirePermission>
                ),
              },
            ],
          },
          { path: paths.notifications, element: <NotificationsPage /> },
          {
            path: '/tickets/:id',
            element: (
              <RequirePermission scope="field.jobs">
                <TicketDetailPage />
              </RequirePermission>
            ),
          },
          {
            path: '/tickets/:id/success',
            element: (
              <RequirePermission scope="field.jobs">
                <SuccessPage />
              </RequirePermission>
            ),
          },
          {
            path: '/tickets/:id/:workflow/captured',
            element: (
              <RequirePermission scope="field.jobs">
                <WorkflowCapturedPage />
              </RequirePermission>
            ),
          },
          {
            path: '/tickets/:id/:workflow/:step',
            element: (
              <RequirePermission scope="field.jobs">
                <StepPage />
              </RequirePermission>
            ),
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
