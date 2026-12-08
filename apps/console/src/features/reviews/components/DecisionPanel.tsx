import {
  requiredPhotoSlots,
  ReviewBody,
  stepDefinition,
  StepKey,
  type TicketDetail,
  WORKFLOW_LABEL,
  WorkflowKey,
} from '@fsm/contract';
import clsx from 'clsx';
import { Check, CircleAlert, ShieldCheck, Undo2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { SelectField, TextAreaField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { zodFieldErrors } from '@/lib/forms';
import { STEP_STATUS_LABEL } from '@/lib/labels';
import { useReviewTicket } from '../queries';

const SEPARATOR = ':';

/** Default step to reopen: the photos step of the last workflow (what the API does by default too). */
function defaultReopen(ticket: TicketDetail): string {
  const workflows = [...ticket.workflows].sort((a, b) => a.position - b.position);
  const last = workflows[workflows.length - 1];
  return last ? `${last.key}${SEPARATOR}PHOTOS` : '';
}

function parseReopen(value: string) {
  const [workflow, step] = value.split(SEPARATOR);
  const parsedWorkflow = WorkflowKey.safeParse(workflow);
  const parsedStep = StepKey.safeParse(step);
  return parsedWorkflow.success && parsedStep.success
    ? { workflow: parsedWorkflow.data, step: parsedStep.data }
    : undefined;
}

function ChecklistLine({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li className="flex items-start gap-2 text-[13px]">
      {ok ? (
        <Check
          size={16}
          strokeWidth={2.5}
          aria-hidden="true"
          className="mt-px shrink-0 text-success"
        />
      ) : (
        <CircleAlert
          size={16}
          strokeWidth={2}
          aria-hidden="true"
          className="mt-px shrink-0 text-warning"
        />
      )}
      <span className={clsx('font-medium', ok ? 'text-ink-soft' : 'text-ink')}>{children}</span>
    </li>
  );
}

/** What was submitted, counted from the ticket itself. The reviewer still judges the content. */
function SubmissionChecklist({ ticket }: { ticket: TicketDetail }) {
  const steps = ticket.workflows.flatMap((workflow) => workflow.steps);
  const done = steps.filter((s) => s.status === 'COMPLETED').length;
  const skipped = steps.filter((s) => s.status === 'SKIPPED').length;
  const open = steps.length - done - skipped;

  const required = ticket.workflows.flatMap((workflow) =>
    requiredPhotoSlots(workflow.key, ticket.plan).map((slot) => ({ workflow: workflow.key, slot })),
  );
  const present = required.filter((r) =>
    ticket.photos.some((p) => p.workflow === r.workflow && p.slot === r.slot),
  ).length;

  return (
    <ul className="space-y-1.5" data-testid="submission-checklist">
      <ChecklistLine ok={open === 0}>
        {open === 0
          ? `All ${done} steps done${skipped > 0 ? `, ${skipped} not required` : ''}`
          : `${open} of ${steps.length} steps are not done`}
      </ChecklistLine>
      <ChecklistLine ok={present === required.length}>
        {`${present} of ${required.length} required photos uploaded`}
      </ChecklistLine>
      <ChecklistLine ok={ticket.devices.length > 0}>
        {ticket.devices.length > 0
          ? `${ticket.devices.length === 1 ? '1 device' : `${ticket.devices.length} devices`} bound to this vehicle`
          : 'No device is bound to this ticket'}
      </ChecklistLine>
    </ul>
  );
}

/**
 * The reviewer's two ways out: activate and close, or send back with a note and the
 * step to restart from. Rejecting reopens that step and everything after it.
 */
export function DecisionPanel({
  ticket,
  onDecided,
}: {
  ticket: TicketDetail;
  /** Called after the API accepts the decision, with the updated ticket. */
  onDecided: (ticket: TicketDetail) => void;
}) {
  const review = useReviewTicket(ticket.id);
  const [confirmingApprove, setConfirmingApprove] = useState(false);
  const [note, setNote] = useState('');
  const [reopenFrom, setReopenFrom] = useState(() => defaultReopen(ticket));
  const [noteError, setNoteError] = useState<string>();
  const workflows = [...ticket.workflows].sort((a, b) => a.position - b.position);
  const technician = ticket.assigneeName ?? 'the technician';
  const pendingDecision = review.isPending ? review.variables?.decision : undefined;

  const approve = () => {
    review.mutate(
      { decision: 'APPROVE' },
      {
        onSuccess: (updated) => {
          setConfirmingApprove(false);
          toast.success(`Ticket ${updated.id} activated and closed.`);
          onDecided(updated);
        },
        onError: (error) => {
          setConfirmingApprove(false);
          toast.error(errorMessage(error));
        },
      },
    );
  };

  const reject = (event: FormEvent) => {
    event.preventDefault();
    const body = { decision: 'REJECT' as const, note, reopenFrom: parseReopen(reopenFrom) };
    const parsed = ReviewBody.safeParse(body);
    if (!parsed.success) {
      setNoteError(zodFieldErrors(parsed.error, body, { note: 'Note' }).note);
      return;
    }
    setNoteError(undefined);
    review.mutate(parsed.data, {
      onSuccess: (updated) => {
        toast.success(`Ticket ${updated.id} sent back to ${technician} for rework.`);
        onDecided(updated);
      },
      onError: (error) => {
        const field = serverFieldErrors(error).note;
        if (field) setNoteError(field);
        else toast.error(errorMessage(error));
      },
    });
  };

  return (
    <div data-testid="decision-panel">
      <h2 className="text-base font-bold text-ink">Decision</h2>
      <div className="mt-3">
        <SubmissionChecklist ticket={ticket} />
      </div>

      <Button
        variant="primary"
        className="mt-5 h-11 w-full"
        onClick={() => setConfirmingApprove(true)}
        disabled={review.isPending}
        icon={<ShieldCheck size={16} strokeWidth={2} aria-hidden="true" />}
        data-testid="review-approve"
      >
        Activate and close
      </Button>
      <p className="mt-2 text-[13px] text-muted">
        Marks the devices as installed on {ticket.vehicleNumber} and closes the ticket.
      </p>

      <form noValidate onSubmit={reject} className="mt-6 space-y-3.5 border-t border-line pt-5">
        <h3 className="text-sm font-bold text-ink">Or send it back for rework</h3>
        <TextAreaField
          label={`What should ${technician} fix?`}
          name="note"
          value={note}
          maxLength={500}
          onChange={(event) => {
            setNote(event.target.value);
            setNoteError(undefined);
          }}
          error={noteError}
          hint="The technician sees this note at the top of the ticket."
          placeholder="For example: the number plate is not readable in the vehicle photo"
          data-testid="review-note"
        />
        <SelectField
          label="Send back to step"
          name="reopenFrom"
          value={reopenFrom}
          onChange={(event) => setReopenFrom(event.target.value)}
          hint="This step and every step after it must be done again."
          data-testid="review-reopen-from"
        >
          {workflows.map((workflow) => (
            <optgroup key={workflow.key} label={WORKFLOW_LABEL[workflow.key]}>
              {[...workflow.steps]
                .sort((a, b) => a.position - b.position)
                .map((step, index) => (
                  <option
                    key={step.key}
                    value={`${workflow.key}${SEPARATOR}${step.key}`}
                    disabled={step.status === 'SKIPPED'}
                  >
                    {`Step ${index + 1}: ${stepDefinition(step.key).title}${
                      step.status === 'SKIPPED'
                        ? ` (${STEP_STATUS_LABEL.SKIPPED.toLowerCase()})`
                        : ''
                    }`}
                  </option>
                ))}
            </optgroup>
          ))}
        </SelectField>
        <Button
          type="submit"
          variant="danger-outline"
          className="w-full"
          loading={pendingDecision === 'REJECT'}
          disabled={review.isPending}
          icon={<Undo2 size={16} strokeWidth={2} aria-hidden="true" />}
          data-testid="review-reject"
        >
          Send back for rework
        </Button>
      </form>

      {review.isError && !noteError ? (
        <Notice tone="danger" role="alert" className="mt-4" data-testid="review-error">
          {errorMessage(review.error)}
        </Notice>
      ) : null}

      {confirmingApprove ? (
        <ConfirmDialog
          title={`Activate and close ticket ${ticket.id}?`}
          description={`The devices on ${ticket.vehicleNumber} go live and ${technician} sees the job as closed. This cannot be undone.`}
          confirmLabel="Activate and close"
          cancelLabel="Keep reviewing"
          tone="primary"
          pending={pendingDecision === 'APPROVE'}
          onConfirm={approve}
          onClose={() => setConfirmingApprove(false)}
          confirmTestId="review-approve-confirm"
        />
      ) : null}
    </div>
  );
}
