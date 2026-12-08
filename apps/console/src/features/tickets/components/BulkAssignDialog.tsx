import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { useTechnicians } from '@/features/technicians/queries';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { useBulkAssignTickets } from '../queries';
import { TechnicianPicker } from './TechnicianPicker';

/**
 * Offer several vehicles' tickets (usually a whole sale) to one technician in one go. Each
 * still shows up on their phone to accept or reject; any that cannot be offered any more
 * (taken or cancelled meanwhile) are listed afterwards.
 */
export function BulkAssignDialog({
  ticketIds,
  city,
  title,
  onClose,
}: {
  ticketIds: number[];
  city: string;
  title: string;
  onClose: () => void;
}) {
  const technicians = useTechnicians();
  const assign = useBulkAssignTickets();
  const [technicianId, setTechnicianId] = useState('');
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!technicianId) {
      setError('Choose a technician');
      return;
    }
    const name = technicians.data?.find((t) => t.id === technicianId)?.name ?? 'the technician';
    assign.mutate(
      { ticketIds, technicianId },
      {
        onSuccess: ({ offered, skipped }) => {
          if (offered.length > 0) {
            toast.success(
              `${plural(offered.length, 'vehicle')} offered to ${name}. You will be told when they answer.`,
            );
          }
          for (const skip of skipped) toast.error(`Ticket ${skip.ticketId}: ${skip.reason}`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      title={title}
      description={`${plural(ticketIds.length, 'vehicle')} in ${city || 'this sale'}. The technician gets each job on their phone and accepts or rejects it.`}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      testId="bulk-assign-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={assign.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={assign.isPending}
            data-testid="bulk-assign-confirm"
          >
            Send {plural(ticketIds.length, 'job offer')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {assign.isError ? (
          <Notice tone="danger" role="alert">
            {errorMessage(assign.error)}
          </Notice>
        ) : null}
        <TechnicianPicker
          city={city}
          value={technicianId}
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
