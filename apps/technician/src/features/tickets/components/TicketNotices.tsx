import type { TicketDetail } from '@fsm/contract';
import { Notice } from '@/components/ui/Notice';
import { formatDateTime } from '@/lib/format';

/** The banner that explains a ticket's state when it is not simply "carry on". */
export function TicketNotices({ ticket }: { ticket: TicketDetail }) {
  switch (ticket.status) {
    case 'REWORK': {
      const review = ticket.review;
      return (
        <Notice tone="danger" role="status" title="Rework needed" testId="rework-banner">
          <p className="mt-0.5 whitespace-pre-line" data-testid="rework-note">
            {review?.note?.trim() ||
              'The IoT team sent this job back. Redo the open steps and submit again.'}
          </p>
          {review && (
            <p className="mt-1.5 text-label text-ink-soft">
              {review.reviewerName ?? 'IoT team'} · {formatDateTime(review.reviewedAt)}
            </p>
          )}
        </Notice>
      );
    }
    case 'IN_REVIEW':
      return (
        <Notice tone="info" role="status" title="Under IoT review" testId="review-notice">
          <p className="mt-0.5">
            The IoT team is checking this job before activating the device. You can look at what you
            captured, but nothing can be changed now.
          </p>
        </Notice>
      );
    case 'CLOSED':
      return (
        <Notice tone="success" role="status" title="Closed" testId="closed-notice">
          <p className="mt-0.5">
            The IoT team approved this job and the device is active
            {ticket.closedAt ? ` (${formatDateTime(ticket.closedAt)})` : ''}.
          </p>
        </Notice>
      );
    case 'CANCELLED':
      return (
        <Notice tone="neutral" role="status" title="Cancelled" testId="cancelled-notice">
          <p className="mt-0.5">This ticket was cancelled. No work is needed.</p>
        </Notice>
      );
    default:
      return null;
  }
}
