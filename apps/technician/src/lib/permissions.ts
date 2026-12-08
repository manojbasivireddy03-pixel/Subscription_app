import { DEFAULT_ROLE_PERMISSIONS, type PermissionScope } from '@fsm/contract';
import { useSession } from './session';

export function useHasPermission(scope: PermissionScope): boolean {
  const user = useSession((state) => state.user);
  if (!user) return false;
  return user.permissions?.includes(scope) ?? DEFAULT_ROLE_PERMISSIONS[user.role].includes(scope);
}
