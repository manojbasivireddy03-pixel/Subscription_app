import type { PermissionScope, RouteAuth } from '@fsm/contract';
import { ShieldAlert, SlidersHorizontal } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ButtonLink } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/States';
import { useMe } from '@/features/auth/queries';
import { useSimulatorAvailable } from '@/features/config/queries';
import { ROLE_LABEL } from '@/lib/labels';
import { useCan } from '@/lib/permissions';
import { useSession } from '@/lib/session';

/** Where the login page sends the user back to after signing in. */
export interface LoginRedirectState {
  from?: string;
  /** Why the user landed on the login page, shown above the form. */
  reason?: 'technician';
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const token = useSession((state) => state.token);
  const user = useSession((state) => state.user);
  const setUser = useSession((state) => state.setUser);
  const signOut = useSession((state) => state.signOut);
  const location = useLocation();
  const navigate = useNavigate();
  const me = useMe();

  useEffect(() => {
    if (me.data) setUser(me.data);
  }, [me.data, setUser]);

  // The console is for staff. A technician session (e.g. a pasted token) does not count here.
  const isTechnician = (me.data ?? user)?.role === 'TECHNICIAN';
  useEffect(() => {
    if (!isTechnician) return;
    signOut();
    const state: LoginRedirectState = { reason: 'technician' };
    void navigate('/login', { replace: true, state });
  }, [isTechnician, signOut, navigate]);

  if (!token || !user) {
    const state: LoginRedirectState = { from: `${location.pathname}${location.search}` };
    return <Navigate to="/login" replace state={state} />;
  }
  if (isTechnician) return null;
  return children;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center p-8">{children}</div>;
}

/**
 * Layout route: renders its child pages only for roles the contract allows on `route`;
 * everyone else gets an explanation instead of a page that would fail on its first request.
 */
export function RequireRole({
  route,
  what,
}: {
  route: { auth: RouteAuth; permission?: PermissionScope };
  /** Subject of the sentence shown to roles without access, e.g. "The review queue". */
  what: string;
}) {
  const allowed = useCan(route);
  const role = useSession((state) => state.user?.role);
  if (allowed) return <Outlet />;
  return (
    <Centered>
      <EmptyState
        icon={ShieldAlert}
        title={`${what} is not part of your role`}
        description={
          role
            ? `You are signed in as ${ROLE_LABEL[role]}. Ask an admin if you need this access.`
            : undefined
        }
        action={<ButtonLink to="/">Go to dashboard</ButtonLink>}
      />
    </Centered>
  );
}

/** Layout route: the simulator page exists only while the API offers its simulator controls. */
export function RequireSimulator() {
  const simulator = useSimulatorAvailable();
  if (simulator.isPending) {
    return (
      <div className="space-y-4 p-8" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (simulator.available) return <Outlet />;
  return (
    <Centered>
      <EmptyState
        icon={SlidersHorizontal}
        title="The simulator is switched off"
        description="The demo controls are not available on this server."
        action={<ButtonLink to="/">Go to dashboard</ButtonLink>}
      />
    </Centered>
  );
}
