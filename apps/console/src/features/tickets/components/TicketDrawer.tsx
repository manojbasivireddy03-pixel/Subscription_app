import type { TicketDetail } from '@fsm/contract';
import { Ban, ClipboardCheck, SearchX } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, SectionHeading } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { Skeleton, SkeletonLines } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState, Notice } from '@/components/ui/States';
import { routes } from '@/lib/api';
import { isNotFound } from '@/lib/errors';
import { useCan } from '@/lib/permissions';
import { isCancellable, initialBroadcast, ticketKind } from '../lib/ticketText';
import { useTicket } from '../queries';
import { CancelTicketDialog } from './CancelTicketDialog';
import { DISPATCHABLE, DispatchPanel } from './DispatchPanel';
import { PhotoGallery } from './PhotoGallery';
import { ReviewSummary } from './ReviewSummary';
import { TicketDeviceHealth } from './TicketDeviceHealth';
import { TicketFacts } from './TicketFacts';
import { TicketStatusBadge } from './TicketStatusBadge';
import { Timeline } from './Timeline';
import { WorkflowSteps } from './WorkflowSteps';

/** Router state set by the raise-ticket form so the drawer can confirm what just happened. */
export interface TicketDrawerState {
  justRaised?: boolean;
}

function Panel({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <Card className="px-5 py-4" data-testid={testId}>
      {children}
    </Card>
  );
}

function RaisedBanner({ ticket }: { ticket: TicketDetail }) {
  if (ticket.status === 'PENDING_DISPATCH') {
    return (
      <Notice tone="success" role="status" data-testid="raise-result">
        Ticket raised. Nobody has been offered it yet: choose a technician below when you are ready.
      </Notice>
    );
  }
  if (ticket.dispatchMode === 'DIRECT') {
    const offered = [...ticket.events].reverse().find((event) => event.type === 'OFFERED');
    return (
      <Notice tone="success" role="status" data-testid="raise-result">
        Ticket raised. {offered ? `${offered.message.replace(/ by .*$/, '')}.` : ''} You will be
        told when they accept or reject it.
      </Notice>
    );
  }
  const broadcast = initialBroadcast(ticket);
  if (broadcast?.count === 0) {
    return (
      <Notice tone="warning" role="status" data-testid="raise-result">
        Ticket raised, but no technician in {ticket.city} is online, so nobody was offered the job.
        Re-broadcast it later or assign it to someone below.
      </Notice>
    );
  }
  return (
    <Notice tone="success" role="status" data-testid="raise-result">
      Ticket raised. {broadcast ? `${broadcast.message}.` : 'It is being offered to technicians.'}{' '}
      The first one to accept gets the job.
    </Notice>
  );
}

function TicketBody({ ticket, justRaised }: { ticket: TicketDetail; justRaised: boolean }) {
  const workflows = [...ticket.workflows].sort((a, b) => a.position - b.position);
  return (
    <div className="space-y-4">
      {justRaised && (ticket.status === 'OPEN' || ticket.status === 'PENDING_DISPATCH') ? (
        <RaisedBanner ticket={ticket} />
      ) : null}

      {DISPATCHABLE.has(ticket.status) ? (
        <Panel>
          <DispatchPanel ticket={ticket} />
        </Panel>
      ) : null}

      {ticket.review ? (
        <Panel>
          <SectionHeading title="Latest review" className="mb-2" />
          <ReviewSummary review={ticket.review} />
        </Panel>
      ) : null}

      <Panel testId="ticket-facts">
        <SectionHeading title="Job details" className="mb-2" />
        <TicketFacts ticket={ticket} />
      </Panel>

      <Panel testId="ticket-workflows">
        <SectionHeading title="Workflows" className="mb-3" />
        {workflows.map((workflow, index) => (
          <div
            key={workflow.key}
            className={index > 0 ? 'mt-6 border-t border-line pt-6' : undefined}
          >
            <WorkflowSteps ticket={ticket} workflow={workflow} />
          </div>
        ))}
      </Panel>

      <Panel testId="ticket-photos">
        <SectionHeading
          title="Photos"
          aside={ticket.photos.length > 0 ? `${ticket.photos.length} uploaded` : undefined}
          className="mb-2"
        />
        <PhotoGallery ticket={ticket} />
      </Panel>

      <Panel>
        <TicketDeviceHealth ticket={ticket} />
      </Panel>

      <Panel testId="ticket-timeline">
        <SectionHeading title="Timeline" className="mb-3" />
        <Timeline events={ticket.events} />
      </Panel>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading ticket">
      {[5, 4, 6].map((lines, index) => (
        <Card key={index} className="px-5 py-4">
          <Skeleton className="mb-4 h-4 w-32" />
          <SkeletonLines lines={lines} />
        </Card>
      ))}
    </div>
  );
}

/**
 * Ticket detail in a right-hand drawer, rendered by the `/tickets/:ticketId` route so
 * every ticket has a shareable address. Closing returns to the list with its filters.
 */
export function TicketDrawer() {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = Number(params.ticketId);
  const validId = Number.isInteger(id) && id > 0;
  const ticket = useTicket(validId ? id : null);
  const canCancel = useCan(routes.tickets.cancel);
  const canReview = useCan(routes.tickets.review);
  const [cancelling, setCancelling] = useState(false);
  const justRaised = (location.state as TicketDrawerState | null)?.justRaised === true;

  const close = () => void navigate({ pathname: '/tickets', search: location.search });
  const data = ticket.data;

  // Tickets nobody has accepted are cancelled from the dispatch panel instead.
  const showCancel =
    data !== undefined &&
    canCancel &&
    isCancellable(data) &&
    data.status !== 'OPEN' &&
    data.status !== 'PENDING_DISPATCH';
  const showReview = data?.status === 'IN_REVIEW' && canReview;

  return (
    <Drawer
      label={validId ? `Ticket ${id}` : 'Ticket'}
      onClose={close}
      testId="ticket-drawer"
      header={
        data ? (
          <div data-testid="ticket-drawer-header" data-status={data.status}>
            <p className="code-like text-[13px] font-semibold text-muted">ID {data.id}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <p className="code-like text-[22px] leading-tight font-bold text-ink">
                {data.vehicleNumber}
              </p>
              <TicketStatusBadge ticket={data} />
            </div>
            <p className="mt-1 text-[13px] text-muted">
              {ticketKind(data)}, {data.city}
            </p>
          </div>
        ) : (
          <div>
            <p className="code-like text-[13px] font-semibold text-muted">
              {validId ? `ID ${id}` : 'Ticket'}
            </p>
            {ticket.isPending && validId ? <Skeleton className="mt-2 h-6 w-44" /> : null}
          </div>
        )
      }
      footer={
        showCancel || showReview ? (
          <div className="flex items-center justify-between gap-3">
            {showCancel ? (
              <Button
                variant="danger-outline"
                onClick={() => setCancelling(true)}
                icon={<Ban size={16} strokeWidth={2} aria-hidden="true" />}
                data-testid="ticket-cancel"
              >
                Cancel ticket
              </Button>
            ) : (
              <span />
            )}
            {showReview ? (
              <ButtonLink
                to={`/reviews/${id}`}
                variant="primary"
                icon={<ClipboardCheck size={16} strokeWidth={2} aria-hidden="true" />}
                data-testid="ticket-open-review"
              >
                Review submission
              </ButtonLink>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {!validId || isNotFound(ticket.error) ? (
        <EmptyState
          icon={SearchX}
          title="There is no ticket with this ID"
          description="Check the number, or find the ticket by vehicle number in the list."
          action={<Button onClick={close}>Back to tickets</Button>}
        />
      ) : data ? (
        <TicketBody ticket={data} justRaised={justRaised} />
      ) : ticket.isError ? (
        <ErrorState
          error={ticket.error}
          title="Could not load this ticket"
          onRetry={() => void ticket.refetch()}
        />
      ) : (
        <DrawerSkeleton />
      )}
      {cancelling && data ? (
        <CancelTicketDialog ticket={data} onClose={() => setCancelling(false)} />
      ) : null}
    </Drawer>
  );
}
