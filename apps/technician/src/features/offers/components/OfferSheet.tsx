import {
  formatDate,
  formatDateRange,
  PLAN_LABEL,
  ticketTypeLabel,
  type Offer,
} from '@fsm/contract';
import { Clock, EyeOff, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { LabelValue } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TextAreaField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/toast';
import { errorMessage, isApiError } from '@/lib/errors';
import { formatTime, plural } from '@/lib/format';
import { paths } from '@/lib/paths';
import { useAcceptOffer, useDeclineOffer } from '../queries';
import { useOfferQueue, type QueuedOffer } from '../store';

export const OFFER_TAKEN_MESSAGE = 'This job was just taken by another technician';

/** The usual reasons, so rejecting takes one tap. "Other" asks for a few words instead. */
export const REJECT_REASONS = [
  'Busy with another job on these dates',
  'Too far from where I am working',
  'On leave or not available',
  'I do not have the device for this job',
  'Other',
] as const;
type RejectReason = (typeof REJECT_REASONS)[number];

function OfferFacts({ offer }: { offer: Offer }) {
  return (
    <dl className="flex flex-col gap-2.5">
      <LabelValue label="Job type">{ticketTypeLabel(offer.type)}</LabelValue>
      <LabelValue label="Device type">{PLAN_LABEL[offer.plan]}</LabelValue>
      <LabelValue label="City and state">
        {offer.city}, {offer.state}
      </LabelValue>
      <LabelValue label="Appointment dates">
        {formatDateRange(offer.appointmentFrom, offer.appointmentTo)}
      </LabelValue>
      <LabelValue label="Job completion due date">{formatDate(offer.dueDate)}</LabelValue>
      <LabelValue label="Relay installation">{offer.relayInstallation ? 'Yes' : 'No'}</LabelValue>
      <LabelValue label="Service charge">
        {offer.serviceChargeApplicable ? 'Applicable' : 'Not applicable'}
      </LabelValue>
    </dl>
  );
}

/** The reason as the office reads it: the chosen reason, plus the note when there is one. */
function composeReason(choice: RejectReason | null, note: string): string {
  const text = note.trim();
  if (choice === null) return '';
  if (choice === 'Other') return text;
  return text ? `${choice}. ${text}` : choice;
}

interface OfferSheetProps {
  entry: QueuedOffer;
  /** How many more offers are queued behind this one. */
  waiting: number;
}

/**
 * The job offer. A live offer cannot be dismissed: it is answered with Accept or Reject.
 * One the technician opened themselves from "Available jobs" can also just be closed.
 * Rejecting asks why, so the office knows whom to try next.
 */
export function OfferSheet({ entry, waiting }: OfferSheetProps) {
  const { offer, source } = entry;
  const navigate = useNavigate();
  const remove = useOfferQueue((state) => state.remove);
  const accept = useAcceptOffer();
  const decline = useDeclineOffer();
  const busy = accept.isPending || decline.isPending;
  const pushed = source === 'push';
  const [rejecting, setRejecting] = useState(false);
  const [choice, setChoice] = useState<RejectReason | null>(null);
  const [note, setNote] = useState('');
  const [reasonError, setReasonError] = useState<string>();

  // Awaited rather than passed as callbacks: a refetch can drop this offer from the queue
  // (unmounting the sheet) before the answer lands, and the technician must still end up
  // on the ticket they just won.
  const onAccept = async () => {
    try {
      const ticket = await accept.mutateAsync(offer.id);
      remove(offer.id);
      toast.success(`Job accepted. ${ticket.vehicleNumber} is in your open tickets`);
      navigate(paths.ticket(ticket.id));
    } catch (error) {
      if (isApiError(error, 'OFFER_UNAVAILABLE')) {
        remove(offer.id);
        toast.error(errorMessage(error, OFFER_TAKEN_MESSAGE));
      }
      // Anything else stays on the sheet as an inline message with both actions live.
    }
  };

  const onReject = async () => {
    const reason = composeReason(choice, note);
    if (choice === null) {
      setReasonError('Choose a reason');
      return;
    }
    if (reason.length < 3) {
      setReasonError('Tell the office why in a few words');
      return;
    }
    try {
      await decline.mutateAsync({ offerId: offer.id, reason });
      remove(offer.id);
      toast.info(
        offer.direct ? 'Job rejected. The office will choose another technician' : 'Job rejected',
      );
    } catch (error) {
      // Already gone on the server (taken, cancelled, expired): nothing left to reject.
      if (isApiError(error, 'OFFER_UNAVAILABLE') || isApiError(error, 'NOT_FOUND')) {
        remove(offer.id);
      }
    }
  };

  const failure = accept.error ?? decline.error;
  const showFailure =
    failure && !isApiError(failure, 'OFFER_UNAVAILABLE') && !isApiError(failure, 'NOT_FOUND');

  const deadline = offer.direct
    ? `Please answer by ${formatTime(offer.expiresAt)}`
    : `Open until ${formatTime(offer.expiresAt)}, or until another technician accepts`;

  return (
    <Sheet
      open
      layer="top"
      testId="offer-sheet"
      title={
        rejecting
          ? 'Reject this job?'
          : offer.direct
            ? 'New job for you'
            : pushed
              ? 'New job offer'
              : 'Available job'
      }
      dismissable={!pushed && !rejecting}
      onClose={pushed ? undefined : () => remove(offer.id)}
      description={
        <span className="flex items-start gap-1.5">
          <Clock size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
          {deadline}
        </span>
      }
      footer={
        rejecting ? (
          <div className="flex gap-3">
            <Button
              variant="secondary"
              size="lg"
              className="flex-1"
              data-testid="offer-reject-back"
              onClick={() => {
                setRejecting(false);
                setReasonError(undefined);
              }}
              disabled={busy}
            >
              Back
            </Button>
            <Button
              variant="danger"
              size="lg"
              className="flex-[1.6]"
              data-testid="offer-reject-confirm"
              onClick={() => void onReject()}
              loading={decline.isPending}
              disabled={busy}
            >
              Reject job
            </Button>
          </div>
        ) : (
          <div className="flex gap-3">
            <Button
              variant="secondary"
              size="lg"
              className="flex-1"
              data-testid="offer-decline"
              onClick={() => setRejecting(true)}
              disabled={busy}
            >
              Reject
            </Button>
            <Button
              size="lg"
              className="flex-[1.6]"
              data-testid="offer-accept"
              onClick={() => void onAccept()}
              loading={accept.isPending}
              disabled={busy}
            >
              Accept job
            </Button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4" data-offer-id={offer.id} data-ticket-id={offer.ticketId}>
        <div className="rounded-card bg-brand-50 px-4 py-3.5">
          <p className="text-label font-semibold text-brand-700">Vehicle registration number</p>
          <p className="id-text text-2xl font-extrabold text-ink" data-testid="offer-vehicle">
            {offer.vehicleNumber}
          </p>
        </div>

        {offer.direct && (
          <p
            className="flex items-start gap-2 text-label font-semibold text-ink-soft"
            data-testid="offer-direct"
          >
            <UserCheck size={16} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
            {offer.offeredByName
              ? `${offer.offeredByName} chose you for this job`
              : 'The office chose you for this job'}
          </p>
        )}

        {rejecting ? (
          <div className="flex flex-col gap-3" data-testid="offer-reject-form">
            <fieldset>
              <legend className="text-body font-semibold text-ink">
                Why are you rejecting it?
              </legend>
              <div className="mt-1 flex flex-wrap gap-x-2">
                {REJECT_REASONS.map((reason) => (
                  <Chip
                    key={reason}
                    selected={choice === reason}
                    onClick={() => {
                      setChoice(reason);
                      setReasonError(undefined);
                    }}
                    testId={`reject-reason-${REJECT_REASONS.indexOf(reason)}`}
                  >
                    {reason}
                  </Chip>
                ))}
              </div>
            </fieldset>
            <TextAreaField
              label={choice === 'Other' ? 'Your reason' : 'Add a note (optional)'}
              value={note}
              onChange={(value) => {
                setNote(value);
                setReasonError(undefined);
              }}
              maxLength={180}
              placeholder={
                choice === 'Other' ? 'e.g. My van is in the workshop' : 'e.g. Free from Friday'
              }
              testId="reject-note"
            />
            {reasonError && (
              <p
                role="alert"
                className="text-label font-semibold text-danger"
                data-testid="reject-error"
              >
                {reasonError}
              </p>
            )}
          </div>
        ) : (
          <>
            <OfferFacts offer={offer} />
            <p className="flex items-start gap-2 text-label text-muted">
              <EyeOff size={16} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
              The fleet owner's name, phone number and address are shown once you accept.
            </p>
          </>
        )}

        {showFailure && (
          <Notice tone="danger" role="alert" title="That did not go through">
            {errorMessage(failure)}
          </Notice>
        )}

        {waiting > 0 && !rejecting && (
          <p
            className="rounded-full bg-sunken px-3 py-1.5 text-center text-label font-semibold text-ink-soft"
            data-testid="offer-waiting"
          >
            {plural(waiting, 'more job')} waiting after this one
          </p>
        )}
      </div>
    </Sheet>
  );
}
