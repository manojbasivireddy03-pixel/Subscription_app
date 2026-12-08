import type { PermissionScope, Role, RouteAuth } from '@fsm/contract';
import { useCurrentUser } from './session';

/** Whether a role may call a route, read straight from the route's `auth` in the contract. */
export function allows(auth: RouteAuth, role: Role | null | undefined): boolean {
  if (auth === 'public') return true;
  if (!role) return false;
  if (auth === 'any') return true;
  return auth.includes(role);
}

/**
 * Hide or disable an action for roles the API would refuse.
 * Usage: `const canRaise = useCan(routes.tickets.create)`.
 */
export function useCan(route: { auth: RouteAuth; permission?: PermissionScope }): boolean {
  const user = useCurrentUser();
  if (!allows(route.auth, user?.role)) return false;
  return !route.permission || !user?.permissions || user.permissions.includes(route.permission);
}
