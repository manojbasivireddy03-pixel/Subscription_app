import {
  formatDate,
  formatDateRange,
  PLAN_LABEL,
  ticketTypeLabel,
  type Offer,
} from '@fsm/contract';
import { Clock, EyeOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { LabelValue } from '@/components/ui/Card';
import { Notice } from '@/components/ui/Notice';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/toast';
import { errorMessage, isApiError } from '@/lib/errors';
import { formatTime, plural } from '@/lib/format';
import { paths } from '@/lib/paths';
import { useAcceptOffer, useDeclineOffer } from '../queries';
import { useOfferQueue, type QueuedOffer } from '../store';

export const OFFER_TAKEN_MESSAGE = 'This job was just taken by another technician';

function OfferFacts({ offer }: { offer: Offer }) {
  return (
    <dl className="flex flex-col gap-2.5">
      <LabelValue label="Job type">{ticketTypeLabel(offer.type)}</LabelValue>
      <LabelValue label="Device type">{PLAN_LABEL[offer.plan]}</LabelValue>
      <LabelValue label="City">
        {offer.city}, {offer.state}
      </LabelValue>
      <LabelValue label="Appointment">
        {formatDateRange(offer.appointmentFrom, offer.appointmentTo)}
      </LabelValue>
      <LabelValue label="Due date">{formatDate(offer.dueDate)}</LabelValue>
      <LabelValue label="Relay installation">{offer.relayInstallation ? 'Yes' : 'No'}</LabelValue>
      <LabelValue label="Service charge">
        {offer.serviceChargeApplicable ? 'Applicable' : 'Not applicable'}
      </LabelValue>
    </dl>
  );
}

interface OfferSheetProps {
  entry: QueuedOffer;
  /** How many more offers are queued behind this one. */
  waiting: number;
}

/**
 * The job offer. A live offer cannot be dismissed: it is answered with Accept or Decline.
 * One the technician opened themselves from "Available jobs" can also just be closed.
 */
export function OfferSheet({ entry, waiting }: OfferSheetProps) {
  const { offer, source } = entry;
  const navigate = useNavigate();
  const remove = useOfferQueue((state) => state.remove);
  const accept = useAcceptOffer();
  const decline = useDeclineOffer();
  const busy = accept.isPending || decline.isPending;
  const pushed = source === 'push';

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
        toast.error(OFFER_TAKEN_MESSAGE);
      }
      // Anything else stays on the sheet as an inline message with both actions live.
    }
  };

  const onDecline = async () => {
    try {
      await decline.mutateAsync(offer.id);
      remove(offer.id);
    } catch (error) {
      // Already gone on the server (taken, cancelled, expired): nothing left to decline.
      if (isApiError(error, 'OFFER_UNAVAILABLE') || isApiError(error, 'NOT_FOUND')) {
        remove(offer.id);
      }
    }
  };

  const failure = accept.error ?? decline.error;
  const showFailure = failure && !isApiError(failure, 'OFFER_UNAVAILABLE');

  return (
    <Sheet
      open
      layer="top"
      testId="offer-sheet"
      title={pushed ? 'New job offer' : 'Available job'}
      dismissable={!pushed}
      onClose={pushed ? undefined : () => remove(offer.id)}
      description={
        <span className="flex items-start gap-1.5">
          <Clock size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
          Open until {formatTime(offer.expiresAt)}, or until another technician accepts
        </span>
      }
      footer={
        <div className="flex gap-3">
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            data-testid="offer-decline"
            onClick={() => void onDecline()}
            loading={decline.isPending}
            disabled={busy}
          >
            Decline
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
      }
    >
      <div className="flex flex-col gap-4" data-offer-id={offer.id} data-ticket-id={offer.ticketId}>
        <div className="rounded-card bg-brand-50 px-4 py-3.5">
          <p className="text-label font-semibold text-brand-700">Vehicle number</p>
          <p className="id-text text-2xl font-extrabold text-ink" data-testid="offer-vehicle">
            {offer.vehicleNumber}
          </p>
        </div>

        <OfferFacts offer={offer} />

        <p className="flex items-start gap-2 text-label text-muted">
          <EyeOff size={16} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
          The customer's name, phone number and address are shown once you accept.
        </p>

        {showFailure && (
          <Notice tone="danger" role="alert" title="That did not go through">
            {errorMessage(failure)}
          </Notice>
        )}

        {waiting > 0 && (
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
