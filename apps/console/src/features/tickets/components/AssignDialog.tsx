import type { TicketDetail } from '@fsm/contract';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { useTechnicians } from '@/features/technicians/queries';
import { errorMessage } from '@/lib/errors';
import { useAssignTicket } from '../queries';
import { TechnicianPicker } from './TechnicianPicker';

/**
 * Offer a ticket to one technician. They get it on their phone and accept or reject it; a
 * rejection (with the reason) or no answer brings it back to the admins. Choosing someone
 * new withdraws it from whoever had it, including a technician who accepted but has not
 * started.
 */
export function AssignDialog({ ticket, onClose }: { ticket: TicketDetail; onClose: () => void }) {
  const technicians = useTechnicians();
  const assign = useAssignTicket(ticket.id);
  const [technicianId, setTechnicianId] = useState('');
  const [error, setError] = useState<string>();
  const holder = ticket.status === 'ASSIGNED' ? ticket.assigneeName : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!technicianId) {
      setError('Choose a technician');
      return;
    }
    const name = technicians.data?.find((t) => t.id === technicianId)?.name ?? 'the technician';
    assign.mutate(technicianId, {
      onSuccess: () => {
        toast.success(`Job offered to ${name}. You will be told when they accept or reject it.`);
        onClose();
      },
    });
  };

  return (
    <Dialog
      title={holder ? 'Give this job to someone else' : 'Assign a technician'}
      description={`Ticket ${ticket.id}, ${ticket.vehicleNumber} in ${ticket.city}. The technician gets the job on their phone and must accept or reject it.`}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      testId="assign-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={assign.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={assign.isPending}
            disabled={technicians.isPending || (technicians.data ?? []).length === 0}
            data-testid="assign-confirm"
          >
            Send job offer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {holder ? (
          <Notice tone="warning">
            {holder} accepted this job but has not started. Sending it to someone else takes it back
            from {holder}, who is told on their phone.
          </Notice>
        ) : null}
        {assign.isError ? (
          <Notice tone="danger" role="alert">
            {errorMessage(assign.error)}
          </Notice>
        ) : null}
        <TechnicianPicker
          city={ticket.city}
          value={technicianId}
          excludeId={ticket.assigneeId}
          onChange={(id) => {
            setTechnicianId(id);
            setError(undefined);
          }}
          error={error}
        />
      </div>
    </Dialog>
  );
}
