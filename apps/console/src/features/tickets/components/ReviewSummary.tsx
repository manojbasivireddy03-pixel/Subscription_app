import type { TicketReview } from '@fsm/contract';
import { Badge } from '@/components/ui/Badge';
import { formatDateTime } from '@/lib/format';

/** The latest IoT decision on a ticket, with the note the technician was sent. */
export function ReviewSummary({ review }: { review: TicketReview }) {
  const approved = review.decision === 'APPROVE';
  return (
    <div data-testid="latest-review" data-decision={review.decision}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge tone={approved ? 'success' : 'danger'}>
          {approved ? 'Approved and activated' : 'Sent back for rework'}
        </Badge>
        <p className="text-[13px] text-muted">
          {review.reviewerName ?? 'IoT team'}, {formatDateTime(review.reviewedAt)}
        </p>
      </div>
      {review.note ? (
        <blockquote className="mt-3 border-l-2 border-line pl-3.5 text-sm leading-relaxed whitespace-pre-line text-ink">
          {review.note}
        </blockquote>
      ) : null}
    </div>
  );
}
