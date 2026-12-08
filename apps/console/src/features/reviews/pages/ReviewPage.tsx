import { formatAgo, type TicketDetail } from '@fsm/contract';
import { ArrowLeft, SearchX } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ButtonLink } from '@/components/ui/Button';
import { Card, SectionHeading } from '@/components/ui/Card';
import { Skeleton, SkeletonLines } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { PhotoGallery } from '@/features/tickets/components/PhotoGallery';
import { ReviewSummary } from '@/features/tickets/components/ReviewSummary';
import { TicketDeviceHealth } from '@/features/tickets/components/TicketDeviceHealth';
import { TicketFacts } from '@/features/tickets/components/TicketFacts';
import { TicketStatusBadge } from '@/features/tickets/components/TicketStatusBadge';
import { Timeline } from '@/features/tickets/components/Timeline';
import { WorkflowSteps } from '@/features/tickets/components/WorkflowSteps';
import { ticketKind } from '@/features/tickets/lib/ticketText';
import { useTicket } from '@/features/tickets/queries';
import { isNotFound } from '@/lib/errors';
import { TICKET_STATUS_NAME } from '@/lib/labels';
import { usePageHeading } from '@/lib/pageHeading';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { DecisionPanel } from '../components/DecisionPanel';
import { submittedAt, useOrderedReviewQueue } from '../queries';

function Evidence({ ticket }: { ticket: TicketDetail }) {
  const workflows = [...ticket.workflows].sort((a, b) => a.position - b.position);
  return (
    <div className="space-y-4">
      {ticket.review ? (
        <Card className="px-6 py-5">
          <SectionHeading
            title={ticket.status === 'IN_REVIEW' ? 'Previous decision' : 'Latest review'}
            className="mb-2"
          />
          <ReviewSummary review={ticket.review} />
        </Card>
      ) : null}

      {workflows.map((workflow) => (
        <Card key={workflow.key} className="px-6 py-5" data-testid={`evidence-${workflow.key}`}>
          <WorkflowSteps ticket={ticket} workflow={workflow} columns={4} />
        </Card>
      ))}

      <Card className="px-6 py-5" data-testid="evidence-photos">
        <SectionHeading title="Photos" className="mb-3" />
        <PhotoGallery ticket={ticket} size="large" />
      </Card>

      <Card className="px-6 py-5">
        <TicketDeviceHealth ticket={ticket} live columns={4} />
        <p className="mt-3 text-[13px] text-muted">
          Read from the device now, refreshed every few seconds. Step readings above are what it
          reported during the install.
        </p>
      </Card>

      <Card className="px-6 py-5">
        <SectionHeading title="Job details" className="mb-2" />
        <TicketFacts ticket={ticket} />
      </Card>

      <Card className="px-6 py-5">
        <SectionHeading title="Timeline" className="mb-3" />
        <Timeline events={ticket.events} />
      </Card>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading submission">
      {[6, 5, 4].map((lines, index) => (
        <Card key={index} className="px-6 py-5">
          <Skeleton className="mb-4 h-4 w-44" />
          <SkeletonLines lines={lines} />
        </Card>
      ))}
    </div>
  );
}

/** Full-page review: evidence on the left, the decision on the right, always in view. */
export function ReviewPage() {
  const params = useParams();
  const navigate = useNavigate();
  const id = Number(params.ticketId);
  const validId = Number.isInteger(id) && id > 0;
  useDocumentTitle(validId ? `Review ${id}` : 'Review');
  usePageHeading('Review', 'Check the photos and readings, then approve the job or send it back.');
  const ticket = useTicket(validId ? id : null);
  const queue = useOrderedReviewQueue();
  const data = ticket.data;

  const position = queue.entries.findIndex((entry) => entry.ticket.id === id);
  const submitted = data ? submittedAt(data) : null;

  /** After a decision, move straight to the ticket that has waited longest among the rest. */
  const goToNext = () => {
    const rest = queue.entries.filter((entry) => entry.ticket.id !== id);
    const next = position >= 0 ? (rest[position] ?? rest[0]) : rest[0];
    if (next) {
      void navigate(`/reviews/${next.ticket.id}`);
    } else {
      toast.info('The review queue is clear.');
      void navigate('/reviews');
    }
  };

  return (
    <div className="flex h-full flex-col" data-testid="review-page">
      <header className="shrink-0 px-8 pt-7 pb-5">
        <Link
          to="/reviews"
          className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-muted hover:text-ink"
        >
          <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
          Review queue
        </Link>
        {position >= 0 && !queue.isPending ? (
          <span className="ml-2 text-[13px] text-muted tabular-nums" data-testid="queue-position">
            Job {position + 1} of {queue.entries.length}
          </span>
        ) : null}
        {data ? (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="code-like text-[26px] leading-tight font-bold text-ink">
                {data.vehicleNumber}
              </h1>
              <TicketStatusBadge ticket={data} />
            </div>
            <p className="mt-1 text-sm text-muted">
              <span className="code-like">ID {data.id}</span>, {ticketKind(data)}, {data.city}.
              Installed by {data.assigneeName ?? 'an unknown technician'}
              {submitted ? `, submitted ${formatAgo(submitted)}` : ''}.
            </p>
          </>
        ) : (
          <h1 className="code-like mt-2 text-[26px] leading-tight font-bold text-ink">
            {validId ? `Ticket ${id}` : 'Review'}
          </h1>
        )}
      </header>

      {/*
        Keyed by ticket so moving to the next job starts at the top of its evidence.
        A size container, so the pinned decision panel can be capped to the visible height.
      */}
      <div key={id} className="min-h-0 flex-1 overflow-y-auto px-8 pb-8 [container-type:size]">
        {!validId || isNotFound(ticket.error) ? (
          <Card>
            <EmptyState
              icon={SearchX}
              title="There is no ticket with this ID"
              description="It may have been mistyped. Pick a job from the queue instead."
              action={<ButtonLink to="/reviews">Back to review queue</ButtonLink>}
            />
          </Card>
        ) : ticket.isError && !data ? (
          <Card>
            <ErrorState
              error={ticket.error}
              title="Could not load this submission"
              onRetry={() => void ticket.refetch()}
            />
          </Card>
        ) : (
          <div className="flex items-start gap-5 xl:gap-6">
            <div className="min-w-0 flex-1" data-testid="review-evidence">
              {data ? <Evidence ticket={data} /> : <PageSkeleton />}
            </div>
            <aside className="sticky top-0 w-[300px] shrink-0 xl:w-[380px]">
              {/* On a short screen the panel scrolls by itself: both decisions stay reachable. */}
              <Card className="max-h-[100cqh] overflow-y-auto px-5 py-5">
                {!data ? (
                  <SkeletonLines lines={6} />
                ) : data.status === 'IN_REVIEW' ? (
                  <DecisionPanel key={data.id} ticket={data} onDecided={goToNext} />
                ) : (
                  <div data-testid="review-not-waiting">
                    <h2 className="text-base font-bold text-ink">Decision</h2>
                    <Notice tone="info" className="mt-3">
                      This ticket is not waiting for review. Its status is{' '}
                      {TICKET_STATUS_NAME[data.status].toLowerCase()}.
                    </Notice>
                    <div className="mt-4 flex flex-col gap-2">
                      <ButtonLink to="/reviews" variant="primary">
                        Back to review queue
                      </ButtonLink>
                      <ButtonLink to={`/tickets/${data.id}`}>Open ticket</ButtonLink>
                    </div>
                  </div>
                )}
              </Card>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
