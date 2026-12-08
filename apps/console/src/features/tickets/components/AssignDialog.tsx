import type { Technician, TicketDetail } from '@fsm/contract';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { useTechnicians } from '@/features/technicians/queries';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { useAssignTicket } from '../queries';

function optionLabel(technician: Technician): string {
  const state = technician.isOnline ? 'online' : 'offline';
  return `${technician.name} (${state}, ${plural(technician.openTickets, 'open job')})`;
}

const sameCity = (a: string | null, b: string) =>
  (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/** Hand an unclaimed ticket to a named technician. Technicians in the ticket's city come first. */
export function AssignDialog({ ticket, onClose }: { ticket: TicketDetail; onClose: () => void }) {
  const technicians = useTechnicians();
  const assign = useAssignTicket(ticket.id);
  const [technicianId, setTechnicianId] = useState('');
  const [error, setError] = useState<string>();

  const all = technicians.data ?? [];
  const local = all.filter((t) => sameCity(t.city, ticket.city));
  const others = all.filter((t) => !sameCity(t.city, ticket.city));
  const chosen = all.find((t) => t.id === technicianId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!technicianId) {
      setError('Choose a technician');
      return;
    }
    assign.mutate(technicianId, {
      onSuccess: (updated) => {
        toast.success(
          `Ticket ${updated.id} assigned to ${updated.assigneeName ?? 'the technician'}.`,
        );
        onClose();
      },
    });
  };

  return (
    <Dialog
      title="Assign to a technician"
      description={`Ticket ${ticket.id}, ${ticket.vehicleNumber} in ${ticket.city}. Pending offers to everyone else are withdrawn.`}
      onClose={onClose}
      onSubmit={submit}
      testId="assign-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={assign.isPending}>
            Keep unclaimed
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={assign.isPending}
            disabled={technicians.isPending || all.length === 0}
            data-testid="assign-confirm"
          >
            Assign job
          </Button>
        </>
      }
    >
      {technicians.isPending ? (
        <Skeleton className="h-10 w-full" />
      ) : technicians.isError ? (
        <ErrorState
          error={technicians.error}
          title="Could not load technicians"
          onRetry={() => void technicians.refetch()}
          className="py-4"
        />
      ) : all.length === 0 ? (
        <Notice tone="warning">
          There are no technicians on the roster yet. An admin can add one on the Technicians page.
        </Notice>
      ) : (
        <div className="space-y-3">
          {assign.isError ? (
            <Notice tone="danger" role="alert">
              {errorMessage(assign.error)}
            </Notice>
          ) : null}
          <SelectField
            label="Technician"
            name="technicianId"
            value={technicianId}
            onChange={(event) => {
              setTechnicianId(event.target.value);
              setError(undefined);
            }}
            error={error}
            data-autofocus
            data-testid="assign-technician"
          >
            <option value="">Choose a technician</option>
            {local.length > 0 ? (
              <optgroup label={`In ${ticket.city}`}>
                {local.map((t) => (
                  <option key={t.id} value={t.id}>
                    {optionLabel(t)}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {others.length > 0 ? (
              <optgroup label="Other cities">
                {others.map((t) => (
                  <option key={t.id} value={t.id}>
                    {`${optionLabel(t)}${t.city ? `, ${t.city}` : ''}`}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </SelectField>
          {chosen && !sameCity(chosen.city, ticket.city) ? (
            <Notice tone="warning">
              {chosen.name} is based in {chosen.city ?? 'another city'}, not {ticket.city}. Assign
              anyway only if they have agreed to travel.
            </Notice>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
