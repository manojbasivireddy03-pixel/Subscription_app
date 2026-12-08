import type { PermissionScope } from '@fsm/contract';
import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useHasPermission } from '@/lib/permissions';

export function RequirePermission({
  scope,
  children,
}: {
  scope: PermissionScope;
  children: ReactNode;
}) {
  const allowed = useHasPermission(scope);
  if (allowed) return children;

  return (
    <div
      role="alert"
      data-testid="permission-denied"
      className="m-4 flex flex-1 flex-col items-center justify-center rounded-card bg-card p-6 text-center shadow-card"
    >
      <ShieldAlert size={28} strokeWidth={2} className="text-muted" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold text-ink">This feature is not available</h1>
      <p className="mt-1 max-w-xs text-body text-muted">
        Your role does not currently include this access. Ask your admin to update your permissions.
      </p>
    </div>
  );
}
