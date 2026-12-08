import type { Technician } from '@fsm/contract';
import clsx from 'clsx';
import { KeyRound, Pencil, UserCheck, UserPlus, Users, UserX } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Page } from '@/components/ui/Page';
import { EmptyState, ErrorState } from '@/components/ui/States';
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
import { formatPhone, plural } from '@/lib/format';
import { useCan } from '@/lib/permissions';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { SetPasswordDialog } from '../components/SetPasswordDialog';
import { TechnicianDialog } from '../components/TechnicianDialog';
import { useTechnicianRoster } from '../queries';

const COLUMNS = 10;

/** Whether they can sign in: active, or blocked by an admin. */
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

function OnlineStatus({ online }: { online: boolean }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-2 text-[13px] font-semibold',
        online ? 'text-success' : 'text-muted',
      )}
      data-online={online}
    >
      <span
        aria-hidden="true"
        className={clsx('size-2 rounded-full', online ? 'bg-success' : 'bg-faint')}
      />
      {online ? 'Online' : 'Offline'}
    </span>
  );
}

export function TechniciansPage() {
  useDocumentTitle('Technicians');
  const technicians = useTechnicianRoster();
  const canAdd = useCan(routes.technicians.create);
  const canEdit = useCan(routes.technicians.update);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Technician | null>(null);
  const [passwordFor, setPasswordFor] = useState<Technician | null>(null);

  const items = technicians.data ?? [];
  const active = items.filter((t) => t.active);
  const blocked = items.length - active.length;
  const online = active.filter((t) => t.isOnline).length;
  const cities = [...new Set(items.flatMap((t) => (t.city ? [t.city] : [])))].sort();

  return (
    <Page
      fill
      testId="technicians-page"
      title="Technicians"
      description={
        technicians.data
          ? `${plural(active.length, 'technician')} on the roster, ${online} online and taking job offers.${blocked ? ` ${blocked} blocked.` : ''}`
          : 'Who is on the roster, who is online and how much each has on.'
      }
      actions={
        canAdd ? (
          <Button
            variant="primary"
            onClick={() => setAdding(true)}
            icon={<UserPlus size={16} strokeWidth={2} aria-hidden="true" />}
            data-testid="add-technician"
          >
            Add technician
          </Button>
        ) : null
      }
    >
      <TableCard>
        <Table aria-label="Technicians" className="min-w-[1080px]" data-testid="technicians-table">
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Contact</Th>
              <Th>City</Th>
              <Th>Availability</Th>
              <Th align="right">Open</Th>
              <Th align="right">In review</Th>
              <Th align="right">Closed</Th>
              <Th align="right">Devices held</Th>
              <Th>Status</Th>
              <Th align="right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {technicians.isPending ? (
              <SkeletonRows columns={COLUMNS} rows={5} />
            ) : technicians.isError ? (
              <TableMessage columns={COLUMNS}>
                <ErrorState
                  error={technicians.error}
                  title="Could not load technicians"
                  onRetry={() => void technicians.refetch()}
                />
              </TableMessage>
            ) : items.length === 0 ? (
              <TableMessage columns={COLUMNS}>
                <EmptyState
                  icon={Users}
                  title="No technicians yet"
                  description="Jobs can only be offered once someone is on the roster."
                  action={
                    canAdd ? (
                      <Button variant="primary" onClick={() => setAdding(true)}>
                        Add technician
                      </Button>
                    ) : undefined
                  }
                />
              </TableMessage>
            ) : (
              items.map((technician) => (
                <tr
                  key={technician.id}
                  className={clsx(rowClass(), !technician.active && 'bg-surface/60')}
                  data-testid={`technician-row-${technician.id}`}
                  data-phone={technician.phone ?? undefined}
                >
                  <Td
                    className={clsx(
                      'font-semibold',
                      technician.active ? 'text-ink' : 'text-muted line-through',
                    )}
                  >
                    {technician.name}
                  </Td>
                  <Td className="max-w-60">
                    <span className="code-like block whitespace-nowrap text-ink">
                      {formatPhone(technician.phone)}
                    </span>
                    <span
                      className="block truncate text-[13px] text-muted"
                      title={technician.email ?? undefined}
                    >
                      {technician.email ?? <span className="text-warning">No email yet</span>}
                    </span>
                  </Td>
                  <Td className="text-ink-soft">{technician.city ?? 'Not set'}</Td>
                  <Td>
                    {technician.active ? (
                      <OnlineStatus online={technician.isOnline} />
                    ) : (
                      <span className="text-[13px] text-muted">No job offers</span>
                    )}
                  </Td>
                  <Td numeric>{technician.openTickets}</Td>
                  <Td numeric>{technician.inReviewTickets}</Td>
                  <Td numeric>{technician.closedTickets}</Td>
                  <Td numeric>{technician.devicesHeld}</Td>
                  <Td>
                    <AccessStatus active={technician.active} />
                  </Td>
                  <Td>
                    {canEdit ? (
                      <div className="flex justify-end gap-2">
                        <IconButton
                          label={`Edit ${technician.name}`}
                          onClick={() => setEditing(technician)}
                          className="border border-line"
                          data-testid={`technician-edit-${technician.id}`}
                        >
                          <Pencil size={16} strokeWidth={2} aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          label={`Change password for ${technician.name}`}
                          onClick={() => setPasswordFor(technician)}
                          className="border border-line"
                          data-testid={`technician-password-${technician.id}`}
                        >
                          <KeyRound size={16} strokeWidth={2} aria-hidden="true" />
                        </IconButton>
                      </div>
                    ) : null}
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </TableCard>
      {adding ? <TechnicianDialog cities={cities} onClose={() => setAdding(false)} /> : null}
      {editing ? (
        <TechnicianDialog technician={editing} cities={cities} onClose={() => setEditing(null)} />
      ) : null}
      {passwordFor ? (
        <SetPasswordDialog
          technician={passwordFor}
          onClose={() => setPasswordFor(null)}
          onAddEmail={() => {
            setEditing(passwordFor);
            setPasswordFor(null);
          }}
        />
      ) : null}
    </Page>
  );
}
