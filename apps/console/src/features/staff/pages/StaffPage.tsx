import type { StaffMember, Technician } from '@fsm/contract';
import clsx from 'clsx';
import { KeyRound, Pencil, UserCheck, UserPlus, UserX, UsersRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Page } from '@/components/ui/Page';
import { TextField } from '@/components/ui/Field';
import { EmptyState, ErrorState, Notice } from '@/components/ui/States';
import {
  rowClass,
  SkeletonRows,
  Table,
  TableCard,
  TableMessage,
  Td,
  Th,
} from '@/components/ui/Table';
import { routes } from '@/lib/api';
import { formatDay, formatPhone, plural } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/labels';
import { useCan } from '@/lib/permissions';
import { useCurrentUser } from '@/lib/session';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { SetPasswordDialog } from '@/features/technicians/components/SetPasswordDialog';
import { TechnicianDialog } from '@/features/technicians/components/TechnicianDialog';
import { useTechnicianRoster } from '@/features/technicians/queries';
import { AddStaffDialog } from '../components/AddStaffDialog';
import { EditStaffDialog } from '../components/EditStaffDialog';
import { RolePermissionsPanel } from '../components/RolePermissionsPanel';
import { useStaff } from '../queries';

const COLUMNS = 6;

function AccessStatus({ active }: { active: boolean }) {
  const Icon = active ? UserCheck : UserX;
  return (
    <span
      className={clsx(
        'inline-flex h-7 items-center gap-1.5 rounded-control border px-2.5 text-[13px] font-semibold',
        active
          ? 'border-success/40 bg-success-soft text-success'
          : 'border-danger/40 bg-danger-soft text-danger',
      )}
    >
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {active ? 'Active' : 'Blocked'}
    </span>
  );
}

export function StaffPage() {
  useDocumentTitle('Staff & permissions');
  const staff = useStaff();
  const technicians = useTechnicianRoster();
  const me = useCurrentUser();
  const canEditStaff = useCan(routes.staff.update);
  const canEditTechnicians = useCan(routes.technicians.update);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [editingTechnician, setEditingTechnician] = useState<Technician | null>(null);
  const [passwordFor, setPasswordFor] = useState<Technician | null>(null);

  const items = useMemo(() => staff.data ?? [], [staff.data]);
  const cities = [
    ...new Set(technicians.data?.flatMap((t) => (t.city ? [t.city] : [])) ?? []),
  ].sort();
  const activeCount = items.filter((member) => member.active).length;
  const technicianCount = items.filter((member) => member.role === 'TECHNICIAN').length;
  const staffCount = items.length - technicianCount;
  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    if (!needle) return items;
    return items.filter((member) =>
      [
        member.name,
        member.email ?? '',
        member.phone ?? '',
        member.city ?? '',
        ROLE_LABEL[member.role],
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(needle),
    );
  }, [items, search]);

  const technicianFor = (id: string) => technicians.data?.find((item) => item.id === id);
  const totalIsPending = staff.isPending;
  const totalIsError = staff.isError;

  return (
    <Page
      fill
      testId="staff-page"
      title="Staff"
      description={
        staff.data
          ? `${plural(staffCount, 'person', 'people')} can sign in to the console. ${plural(technicianCount, 'technician')} on roster; ${plural(activeCount, 'active')}, ${plural(items.length - activeCount, 'blocked')}.`
          : 'Manage staff and technicians, access status, and role permissions.'
      }
      actions={
        <Button
          variant="primary"
          onClick={() => setAdding(true)}
          icon={<UserPlus size={16} strokeWidth={2} aria-hidden="true" />}
          data-testid="add-staff"
        >
          Create user
        </Button>
      }
    >
      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(330px,0.85fr)]">
        <TableCard className="min-h-[400px]">
          <div className="flex items-center justify-between gap-4 border-b border-line bg-card px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-ink">People and access</h2>
              <p className="mt-0.5 text-xs text-muted">
                Edit account details, roles, and sign-in access.
              </p>
            </div>
            <TextField
              label="Search people"
              hideLabel
              name="staff-search"
              type="search"
              placeholder="Search people…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-56"
              data-testid="staff-search"
            />
          </div>
          {technicians.isError && canEditTechnicians && technicianCount > 0 ? (
            <div className="px-4 pt-3">
              <Notice tone="warning">
                Technician details could not be loaded. Their accounts remain visible; retry the
                technician roster to edit them.
              </Notice>
            </div>
          ) : null}
          <Table
            aria-label="Staff and technicians"
            className="min-w-[760px]"
            data-testid="staff-table"
          >
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Contact</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Added</Th>
                <Th align="right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {totalIsPending ? (
                <SkeletonRows columns={COLUMNS} rows={5} />
              ) : totalIsError ? (
                <TableMessage columns={COLUMNS}>
                  <ErrorState
                    error={staff.error}
                    title="Could not load accounts"
                    onRetry={() => void staff.refetch()}
                  />
                </TableMessage>
              ) : filtered.length === 0 ? (
                <TableMessage columns={COLUMNS}>
                  <EmptyState
                    icon={UsersRound}
                    title={search ? 'No matching people' : 'No accounts yet'}
                    description={
                      search
                        ? 'Try another name, email, phone number, or role.'
                        : 'Create a staff account or add a technician to get started.'
                    }
                  />
                </TableMessage>
              ) : (
                filtered.map((member) => {
                  const technician = member.role === 'TECHNICIAN' ? technicianFor(member.id) : null;
                  const canEdit = member.role === 'TECHNICIAN' ? canEditTechnicians : canEditStaff;
                  const hasDetails = member.role !== 'TECHNICIAN' || Boolean(technician);
                  return (
                    <tr
                      key={member.id}
                      className={clsx(rowClass(), !member.active && 'bg-surface/60')}
                      data-testid={`staff-row-${member.id}`}
                      data-email={member.email ?? ''}
                      data-role={member.role}
                    >
                      <Td
                        className={clsx('font-semibold', member.active ? 'text-ink' : 'text-muted')}
                      >
                        {member.name}
                        {member.id === me?.id ? (
                          <span className="ml-2 font-normal text-muted">(you)</span>
                        ) : null}
                        {member.role === 'TECHNICIAN' && member.isOnline && member.active ? (
                          <span className="ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-success">
                            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                            Online
                          </span>
                        ) : null}
                      </Td>
                      <Td className="max-w-56">
                        {member.email ? (
                          <span className="block truncate text-ink" title={member.email}>
                            {member.email}
                          </span>
                        ) : (
                          <span className="block text-muted">{formatPhone(member.phone)}</span>
                        )}
                        {member.role === 'TECHNICIAN' && member.email ? (
                          <span className="code-like block text-xs text-muted">
                            {formatPhone(member.phone)}
                          </span>
                        ) : null}
                        {member.city ? (
                          <span className="block truncate text-xs text-muted">{member.city}</span>
                        ) : null}
                      </Td>
                      <Td className="whitespace-nowrap text-ink-soft">{ROLE_LABEL[member.role]}</Td>
                      <Td>
                        <AccessStatus active={member.active} />
                      </Td>
                      <Td className="whitespace-nowrap text-ink-soft">
                        {formatDay(member.createdAt)}
                      </Td>
                      <Td>
                        {canEdit ? (
                          <div className="flex justify-end gap-1">
                            <IconButton
                              label={`Edit ${member.name}`}
                              disabled={!hasDetails}
                              onClick={() => {
                                if (member.role === 'TECHNICIAN') {
                                  if (technician) setEditingTechnician(technician);
                                } else {
                                  setEditingStaff(member);
                                }
                              }}
                              className="border border-line"
                              data-testid={`staff-edit-${member.id}`}
                            >
                              <Pencil size={16} strokeWidth={2} aria-hidden="true" />
                            </IconButton>
                            {technician ? (
                              <IconButton
                                label={`Change password for ${technician.name}`}
                                onClick={() => setPasswordFor(technician)}
                                className="border border-line"
                                data-testid={`staff-password-${member.id}`}
                              >
                                <KeyRound size={16} strokeWidth={2} aria-hidden="true" />
                              </IconButton>
                            ) : null}
                          </div>
                        ) : (
                          <span className="block text-right text-xs text-muted">
                            No edit access
                          </span>
                        )}
                      </Td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </TableCard>
        <RolePermissionsPanel />
      </div>
      {adding ? <AddStaffDialog onClose={() => setAdding(false)} /> : null}
      {editingStaff ? (
        <EditStaffDialog
          member={editingStaff}
          currentUserId={me?.id}
          onClose={() => setEditingStaff(null)}
        />
      ) : null}
      {editingTechnician ? (
        <TechnicianDialog
          technician={editingTechnician}
          cities={cities}
          onClose={() => setEditingTechnician(null)}
        />
      ) : null}
      {passwordFor ? (
        <SetPasswordDialog
          technician={passwordFor}
          onClose={() => setPasswordFor(null)}
          onAddEmail={() => {
            setEditingTechnician(passwordFor);
            setPasswordFor(null);
          }}
        />
      ) : null}
    </Page>
  );
}
