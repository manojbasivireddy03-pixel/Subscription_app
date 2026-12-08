import { CancelBody, type TicketDetail } from '@fsm/contract';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextAreaField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { zodFieldErrors } from '@/lib/forms';
import { useCancelTicket } from '../queries';

/** Cancelling cannot be undone, so it asks for a reason that lands on the timeline. */
export function CancelTicketDialog({
  ticket,
  onClose,
}: {
  ticket: TicketDetail;
  onClose: () => void;
}) {
  const cancel = useCancelTicket(ticket.id);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const values = { reason };
    const parsed = CancelBody.safeParse(values);
    if (!parsed.success) {
      setError(zodFieldErrors(parsed.error, values, { reason: 'Reason' }).reason);
      return;
    }
    setError(undefined);
    cancel.mutate(parsed.data.reason, {
      onSuccess: (updated) => {
        toast.success(`Ticket ${updated.id} cancelled.`);
        onClose();
      },
      onError: (failure) => setError(serverFieldErrors(failure).reason),
    });
  };

  const consequence = ticket.assigneeName
    ? `${ticket.assigneeName} will see the job as cancelled and can no longer work on it.`
    : 'Technicians who were offered the job will see the offer disappear.';

  return (
    <Dialog
      title={`Cancel ticket ${ticket.id}?`}
      description={`${ticket.vehicleNumber}. ${consequence} This cannot be undone.`}
      onClose={onClose}
      onSubmit={submit}
      testId="cancel-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={cancel.isPending}>
            Keep ticket
          </Button>
          <Button
            type="submit"
            variant="danger"
            loading={cancel.isPending}
            data-testid="cancel-confirm"
          >
            Cancel ticket
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {cancel.isError && !error ? (
          <Notice tone="danger" role="alert">
            {errorMessage(cancel.error)}
          </Notice>
        ) : null}
        <TextAreaField
          label="Reason"
          name="reason"
          hint="Shown on the ticket timeline."
          placeholder="For example: customer postponed the installation"
          value={reason}
          maxLength={240}
          onChange={(event) => {
            setReason(event.target.value);
            setError(undefined);
          }}
          error={error}
          data-autofocus
          data-testid="cancel-reason"
        />
      </div>
    </Dialog>
  );
}
