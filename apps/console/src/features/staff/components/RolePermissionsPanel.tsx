import {
  ROLE_PERMISSION_SCOPES,
  PERMISSION_REQUIREMENTS,
  Role,
  type PermissionScope,
  type Role as RoleType,
} from '@fsm/contract';
import { ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/Field';
import { EmptyState, ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { ROLE_LABEL } from '@/lib/labels';
import { useCurrentUser, useSession } from '@/lib/session';
import { useRolePermissions, useUpdateRolePermissions } from '../queries';

const DETAILS: Record<PermissionScope, { label: string; description: string }> = {
  'dashboard.view': {
    label: 'View dashboard',
    description: 'See operational totals and team activity.',
  },
  'tickets.view': { label: 'View tickets', description: 'Open ticket lists and ticket details.' },
  'tickets.create': {
    label: 'Create tickets',
    description: 'Raise new installation and service jobs.',
  },
  'tickets.dispatch': {
    label: 'Dispatch tickets',
    description: 'Assign, rebroadcast, and cancel jobs.',
  },
  'tickets.review': {
    label: 'Review tickets',
    description: 'Approve submitted work or send it back.',
  },
  'technicians.view': {
    label: 'View technicians',
    description: 'See the roster and availability.',
  },
  'technicians.manage': {
    label: 'Manage technicians',
    description: 'Add, edit, block, and reset technician access.',
  },
  'inventory.view': {
    label: 'View inventory',
    description: 'See warehouse stock and tracked devices.',
  },
  'inventory.manage': {
    label: 'Manage inventory',
    description: 'Receive, issue, move, or mark stock as defective.',
  },
  'staff.manage': {
    label: 'Manage staff and permissions',
    description: 'Create staff accounts, edit access, and configure role capabilities.',
  },
  'sales.view': { label: 'View sales', description: 'See customers and recorded sales.' },
  'sales.manage': { label: 'Manage sales', description: 'Record sales and update payment status.' },
  'plans.view': { label: 'View plans', description: 'See the plans available for new sales.' },
  'plans.manage': { label: 'Manage plans', description: 'Create and update subscription plans.' },
  'subscriptions.manage': {
    label: 'Manage purchases and renewals',
    description: 'Extend, cancel, or make subscriptions lifetime.',
  },
  'customer_users.manage': {
    label: 'Manage customer users',
    description: 'Add or deactivate customer software users and manage seats.',
  },
  'simulator.manage': {
    label: 'Use simulator controls',
    description: 'Change demo device state for testing.',
  },
  'field.jobs': {
    label: 'Work on assigned jobs',
    description: 'Accept offers and update assigned job steps.',
  },
  'field.inventory': {
    label: 'Manage held devices',
    description: 'View devices held in the technician app and report loss or recovery.',
  },
  'field.account': {
    label: 'Manage field availability',
    description: 'Change availability and view technician account statistics.',
  },
};

function sameScopes(left: PermissionScope[], right: PermissionScope[]): boolean {
  return (
    left.length === right.length &&
    left.every((scope) => right.includes(scope)) &&
    right.every((scope) => left.includes(scope))
  );
}

export function RolePermissionsPanel() {
  const permissions = useRolePermissions();
  const update = useUpdateRolePermissions();
  const currentUser = useCurrentUser();
  const setUser = useSession((state) => state.setUser);
  const [role, setRole] = useState<RoleType>('SALES');
  const configured = permissions.data?.items.find((item) => item.role === role);
  const [selected, setSelected] = useState<PermissionScope[]>([]);

  useEffect(() => {
    if (configured) setSelected(configured.permissions);
  }, [configured]);

  if (permissions.isPending) {
    return (
      <section
        aria-label="Role permissions"
        className="rounded-card border border-line bg-card p-5 shadow-card"
      >
        <p className="text-sm text-muted" role="status">
          Loading role permissions…
        </p>
      </section>
    );
  }

  if (permissions.isError) {
    return (
      <section
        aria-label="Role permissions"
        className="rounded-card border border-line bg-card p-5 shadow-card"
      >
        <ErrorState
          error={permissions.error}
          title="Could not load permissions"
          onRetry={() => void permissions.refetch()}
        />
      </section>
    );
  }

  if (!configured) {
    return (
      <section
        aria-label="Role permissions"
        className="rounded-card border border-line bg-card p-5 shadow-card"
      >
        <EmptyState icon={ShieldAlert} title="Permission settings unavailable" />
      </section>
    );
  }

  const scopes = ROLE_PERMISSION_SCOPES[role];
  const dirty = !sameScopes(selected, configured.permissions);

  const save = () => {
    update.mutate(
      { role, body: { permissions: selected } },
      {
        onSuccess: (saved) => {
          if (currentUser?.role === saved.role) {
            setUser({ ...currentUser, permissions: saved.permissions });
          }
          toast.success(`${ROLE_LABEL[saved.role]} permissions saved.`);
        },
      },
    );
  };

  return (
    <section
      aria-label="Role permissions"
      className="flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-card p-5 shadow-card"
      data-testid="role-permissions"
    >
      <div className="mb-4 shrink-0">
        <h2 className="text-base font-bold text-ink">Role permissions</h2>
        <p className="mt-1 text-[13px] leading-5 text-muted">
          Choose which modules each role can use. Changes apply to everyone with that role and are
          checked by the API; refresh active sessions to update their menus.
        </p>
        <p className="mt-1 text-xs leading-4 text-muted">
          Each role can only use capabilities supported by its account type. Admin staff access
          stays on so admins cannot lock themselves out.
        </p>
      </div>
      <SelectField
        label="Configure role"
        name="permission-role"
        value={role}
        onChange={(event) => {
          const next = Role.options.find((option) => option === event.target.value);
          if (next) setRole(next);
        }}
        wrapperClassName="shrink-0"
        data-testid="permission-role"
      >
        {Role.options.map((option) => (
          <option key={option} value={option}>
            {ROLE_LABEL[option]}
          </option>
        ))}
      </SelectField>

      <div className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto py-1 pr-1">
        {scopes.map((scope) => {
          const required =
            (role === 'ADMIN' && scope === 'staff.manage') ||
            scopes.some(
              (dependent) =>
                selected.includes(dependent) && PERMISSION_REQUIREMENTS[dependent]?.includes(scope),
            );
          const checked = selected.includes(scope);
          return (
            <label
              key={scope}
              className="flex items-start gap-3 rounded-control border border-line px-3 py-2.5 hover:bg-surface"
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={required || update.isPending}
                onChange={(event) => {
                  setSelected((previous) =>
                    event.target.checked
                      ? [...previous, scope]
                      : previous.filter((item) => item !== scope),
                  );
                }}
                className="mt-0.5 size-4 shrink-0 accent-brand-600"
                data-testid={`permission-${scope}`}
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-ink">
                  {DETAILS[scope].label}
                  {required ? <span className="ml-1 text-muted">(required)</span> : null}
                </span>
                <span className="mt-0.5 block text-xs leading-4 text-muted">
                  {DETAILS[scope].description}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {update.isError ? (
        <Notice tone="danger" role="alert" className="mt-3">
          {errorMessage(update.error)}
        </Notice>
      ) : null}
      <div className="mt-4 flex shrink-0 items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-xs text-muted">
          {selected.length} of {scopes.length} enabled
        </span>
        <Button
          variant="primary"
          onClick={save}
          disabled={!dirty}
          loading={update.isPending}
          data-testid="save-role-permissions"
        >
          Save permissions
        </Button>
      </div>
    </section>
  );
}
