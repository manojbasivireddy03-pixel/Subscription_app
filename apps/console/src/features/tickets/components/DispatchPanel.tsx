import { formatAgo, type TicketDetail } from '@fsm/contract';
import { Ban, Megaphone, UserCheck, UserX } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { routes } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, plural } from '@/lib/format';
import { OFFER_STATUS_LABEL } from '@/lib/labels';
import { useCan } from '@/lib/permissions';
import { useRebroadcastTicket, useTicketOffers } from '../queries';
import { AssignDialog } from './AssignDialog';
import { CancelTicketDialog } from './CancelTicketDialog';

/**
 * Shown on unclaimed tickets: who was offered the job and how they answered, plus the
 * three ways out (offer it again, hand it to someone, cancel it). Actions appear only
 * for roles the contract allows; everyone on staff can read the offer list.
 */
export function DispatchPanel({ ticket }: { ticket: TicketDetail }) {
  const offers = useTicketOffers(ticket.id);
  const rebroadcast = useRebroadcastTicket(ticket.id);
  const canRebroadcast = useCan(routes.tickets.rebroadcast);
  const canAssign = useCan(routes.tickets.assign);
  const canCancel = useCan(routes.tickets.cancel);
  const [dialog, setDialog] = useState<'assign' | 'cancel' | null>(null);

  const items = offers.data?.items ?? [];
  const waiting = items.filter((offer) => offer.status === 'PENDING').length;

  const sendAgain = () =>
    rebroadcast.mutate(undefined, {
      onSuccess: ({ offersCreated }) => {
        if (offersCreated > 0) {
          toast.success(`Job offered again to ${plural(offersCreated, 'technician')}.`);
        } else {
          toast.info(
            `No offers went out. Every online technician in ${ticket.city} already has this offer, or nobody is online.`,
          );
        }
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  return (
    <div data-testid="dispatch-panel">
      <SectionHeading title="Dispatch" aside={`Unclaimed, raised ${formatAgo(ticket.createdAt)}`} />

      <div className="mt-2">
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
        ) : items.length === 0 ? (
          <EmptyState
            icon={UserX}
            title="Nobody has been offered this job"
            description={`No technician in ${ticket.city} was online when it was raised. Offer it again once someone is, or assign it directly.`}
            className="py-6"
          />
        ) : (
          <>
            <p className="text-[13px] text-muted" data-testid="offers-summary">
              Offered to {plural(items.length, 'technician')}
              {waiting > 0 ? `, ${waiting} still to reply` : ', nobody left to reply'}
            </p>
            <ul className="mt-2 divide-y divide-line" data-testid="offers-list">
              {items.map((offer) => {
                const status = OFFER_STATUS_LABEL[offer.status];
                return (
                  <li
                    key={offer.offerId}
                    className="flex items-center justify-between gap-3 py-2"
                    data-testid={`offer-${offer.technicianId}`}
                    data-status={offer.status}
                  >
                    <span className="truncate text-sm font-semibold text-ink">
                      {offer.technicianName}
                    </span>
                    <span className="flex shrink-0 items-center gap-2.5">
                      {offer.respondedAt ? (
                        <span className="text-[13px] text-muted">
                          {formatDateTime(offer.respondedAt)}
                        </span>
                      ) : null}
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {canRebroadcast || canAssign || canCancel ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {canAssign ? (
            <Button
              variant="primary"
              onClick={() => setDialog('assign')}
              icon={<UserCheck size={16} strokeWidth={2} aria-hidden="true" />}
              data-testid="dispatch-assign"
            >
              Assign to technician
            </Button>
          ) : null}
          {canRebroadcast ? (
            <Button
              loading={rebroadcast.isPending}
              onClick={sendAgain}
              icon={<Megaphone size={16} strokeWidth={2} aria-hidden="true" />}
              data-testid="dispatch-rebroadcast"
            >
              Re-broadcast
            </Button>
          ) : null}
          {canCancel ? (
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
        <p className="mt-3 text-[13px] text-muted">
          Sales and admins can re-broadcast, assign or cancel this ticket.
        </p>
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
