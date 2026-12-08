import { formatAgo, type OfferRecipient, type TicketDetail } from '@fsm/contract';
import { Ban, Clock, Megaphone, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { routes } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, plural } from '@/lib/format';
import { OFFER_STATUS_LABEL } from '@/lib/labels';
import { useCan } from '@/lib/permissions';
import { useRebroadcastTicket, useTicketOffers } from '../queries';
import { AssignDialog } from './AssignDialog';
import { CancelTicketDialog } from './CancelTicketDialog';

/** The statuses in which the technician can still be (re)chosen. */
export const DISPATCHABLE = new Set<TicketDetail['status']>([
  'PENDING_DISPATCH',
  'OPEN',
  'ASSIGNED',
]);

/** Why the ticket came back to the admins, from its latest timeline entry about it. */
function lastSetback(ticket: TicketDetail) {
  return [...ticket.events]
    .reverse()
    .find((event) => event.type === 'DECLINED' || event.type === 'OFFER_EXPIRED');
}

function OfferRow({ offer }: { offer: OfferRecipient }) {
  const status = OFFER_STATUS_LABEL[offer.status];
  return (
    <li
      className="py-2.5"
      data-testid={`offer-${offer.technicianId}`}
      data-status={offer.status}
      data-direct={offer.direct}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-ink">{offer.technicianName}</span>
          {offer.direct ? (
            <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
              Chosen by admin
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-2.5">
          <span className="text-[13px] text-muted">
            {offer.respondedAt
              ? formatDateTime(offer.respondedAt)
              : offer.status === 'PENDING'
                ? `answer by ${formatDateTime(offer.expiresAt)}`
                : formatDateTime(offer.createdAt)}
          </span>
          <Badge tone={status.tone}>{status.label}</Badge>
        </span>
      </div>
      {offer.declineReason ? (
        <p className="mt-1 text-[13px] text-danger" data-testid="offer-decline-reason">
          Reason: {offer.declineReason}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Who does this job. While nobody has started, the admin can choose a technician (who then
 * accepts or rejects), offer it to everyone in the city, or cancel it; the panel shows who
 * was offered it and what each said, rejection reasons included.
 */
export function DispatchPanel({ ticket }: { ticket: TicketDetail }) {
  const offers = useTicketOffers(ticket.id);
  const rebroadcast = useRebroadcastTicket(ticket.id);
  const canRebroadcast = useCan(routes.tickets.rebroadcast);
  const canAssign = useCan(routes.tickets.assign);
  const canCancel = useCan(routes.tickets.cancel);
  const [dialog, setDialog] = useState<'assign' | 'cancel' | null>(null);

  const items = offers.data?.items ?? [];
  const pending = items.filter((offer) => offer.status === 'PENDING');
  const direct = ticket.status === 'OPEN' && ticket.dispatchMode === 'DIRECT';
  const waitingFor = direct ? pending.find((offer) => offer.direct) : undefined;
  const setback = ticket.status === 'PENDING_DISPATCH' ? lastSetback(ticket) : undefined;

  const offerToCity = () =>
    rebroadcast.mutate(undefined, {
      onSuccess: ({ offersCreated }) => {
        if (offersCreated > 0) {
          toast.success(`Job offered to ${plural(offersCreated, 'technician')} in ${ticket.city}.`);
        } else {
          toast.info(
            `Nobody in ${ticket.city} is online, so no offer went out. It will reach technicians there as they come online.`,
          );
        }
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  const heading =
    ticket.status === 'PENDING_DISPATCH'
      ? 'Needs a technician'
      : ticket.status === 'ASSIGNED'
        ? `Accepted by ${ticket.assigneeName ?? 'a technician'}`
        : direct
          ? 'Waiting for the technician to accept'
          : `Offered to technicians in ${ticket.city}`;

  return (
    <div data-testid="dispatch-panel" data-status={ticket.status}>
      <SectionHeading title={heading} aside={`Raised ${formatAgo(ticket.createdAt)}`} />

      <div className="mt-2 space-y-3">
        {ticket.status === 'PENDING_DISPATCH' ? (
          setback ? (
            <Notice tone="danger" data-testid="dispatch-setback">
              {setback.message}. Choose another technician.
            </Notice>
          ) : (
            <Notice tone="warning" data-testid="dispatch-waiting">
              {ticket.saleId
                ? `Raised from sale ${ticket.saleId}. Nobody has been offered this job yet.`
                : 'Nobody has been offered this job yet.'}
            </Notice>
          )
        ) : null}

        {waitingFor ? (
          <p
            className="flex items-center gap-2 text-sm text-ink-soft"
            data-testid="dispatch-direct"
          >
            <Clock size={16} strokeWidth={2} aria-hidden="true" className="text-warning" />
            {waitingFor.technicianName} must accept or reject by{' '}
            {formatDateTime(waitingFor.expiresAt)}.
          </p>
        ) : null}

        {ticket.status === 'ASSIGNED' ? (
          <p className="text-sm text-ink-soft">
            Work has not started. You can still give it to someone else.
          </p>
        ) : null}

        {offers.isPending ? (
          <div className="space-y-2.5 py-2" role="status" aria-label="Loading offers">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : offers.isError ? (
          <ErrorState
            error={offers.error}
            title="Could not load who was offered this job"
            onRetry={() => void offers.refetch()}
            className="py-6"
          />
        ) : items.length > 0 ? (
          <div>
            <p className="text-[13px] text-muted" data-testid="offers-summary">
              Offered to {plural(items.length, 'technician')}
              {pending.length > 0 ? `, ${pending.length} still to reply` : ''}
            </p>
            <ul className="mt-1 divide-y divide-line" data-testid="offers-list">
              {items.map((offer) => (
                <OfferRow key={offer.offerId} offer={offer} />
              ))}
            </ul>
          </div>
        ) : ticket.status === 'OPEN' ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <UserX size={16} strokeWidth={2} aria-hidden="true" />
            No technician in {ticket.city} was online. It reaches them as they come online.
          </p>
        ) : null}
      </div>

      {canAssign || canRebroadcast || canCancel ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {canAssign ? (
            <Button
              variant="primary"
              onClick={() => setDialog('assign')}
              icon={
                ticket.status === 'PENDING_DISPATCH' ? (
                  <UserPlus size={16} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <UserCheck size={16} strokeWidth={2} aria-hidden="true" />
                )
              }
              data-testid="dispatch-assign"
            >
              {ticket.status === 'PENDING_DISPATCH' ? 'Assign technician' : 'Choose someone else'}
            </Button>
          ) : null}
          {canRebroadcast && ticket.status !== 'ASSIGNED' ? (
            <Button
              loading={rebroadcast.isPending}
              onClick={offerToCity}
              icon={<Megaphone size={16} strokeWidth={2} aria-hidden="true" />}
              data-testid="dispatch-rebroadcast"
            >
              {ticket.status === 'OPEN' && !direct
                ? 'Offer again'
                : `Offer to everyone in ${ticket.city}`}
            </Button>
          ) : null}
          {canCancel && ticket.status !== 'ASSIGNED' ? (
            <Button
              variant="danger-outline"
              className="ml-auto"
              onClick={() => setDialog('cancel')}
              icon={<Ban size={16} strokeWidth={2} aria-hidden="true" />}
              data-testid="dispatch-cancel"
            >
              Cancel ticket
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-muted">An admin chooses the technician for this job.</p>
      )}

      {dialog === 'assign' ? (
        <AssignDialog ticket={ticket} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'cancel' ? (
        <CancelTicketDialog ticket={ticket} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
