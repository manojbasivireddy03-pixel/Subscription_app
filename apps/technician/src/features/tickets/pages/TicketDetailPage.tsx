import { stepDefinition, type TicketDetail } from '@fsm/contract';
import { ArrowRight, Send } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { NotFoundPage } from '@/app/NotFoundPage';
import { Button, buttonClasses } from '@/components/ui/Button';
import { CallUs } from '@/components/ui/CallLink';
import { ActionBar, PageHeader } from '@/components/ui/Screen';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/States';
import { toast } from '@/components/ui/toast';
import { errorMessage, isApiError } from '@/lib/errors';
import { parseTicketId } from '@/lib/params';
import { paths } from '@/lib/paths';
import {
  allStepsFinished,
  hasStarted,
  isEditable,
  nextAvailableStep,
  orderedWorkflows,
} from '@/lib/ticket';
import { TicketNotices } from '../components/TicketNotices';
import { TicketSummaryCard } from '../components/TicketSummaryCard';
import { WorkflowSection } from '../components/WorkflowSection';
import { ticketListPath } from '../listState';
import { useSubmitTicket, useTicket } from '../queries';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="Loading ticket" className="flex flex-col gap-4 p-4">
      <div className="rounded-card bg-card p-4 shadow-card">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-2 h-7 w-44" />
        <Skeleton className="mt-4 h-12 w-full" />
        <div className="mt-5 flex flex-col gap-3.5">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </div>
      </div>
      <div className="rounded-card bg-card p-4 shadow-card">
        <Skeleton className="h-6 w-40" />
        <div className="mt-4 flex flex-col gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The one pinned action: carry on with the next step, or submit when all are done. */
function DetailAction({ ticket }: { ticket: TicketDetail }) {
  const navigate = useNavigate();
  const submit = useSubmitTicket(ticket.id);
  if (!isEditable(ticket.status)) return null;

  const next = nextAvailableStep(ticket);
  if (next) {
    const title = stepDefinition(next.step).title;
    const label = hasStarted(ticket)
      ? `Continue: ${title}`
      : ticket.type === 'SERVICE'
        ? 'Start service'
        : 'Start installation';
    return (
      <ActionBar>
        <Link
          to={paths.step(ticket.id, next.workflow, next.step)}
          data-testid="ticket-continue"
          className={buttonClasses({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          <span className="min-w-0 truncate">{label}</span>
          <ArrowRight size={20} strokeWidth={2} aria-hidden="true" className="shrink-0" />
        </Link>
      </ActionBar>
    );
  }

  if (allStepsFinished(ticket)) {
    return (
      <ActionBar>
        <Button
          size="lg"
          fullWidth
          data-testid="ticket-submit"
          loading={submit.isPending}
          icon={<Send size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={() =>
            submit.mutate(undefined, {
              onSuccess: () => navigate(paths.success(ticket.id), { replace: true }),
              onError: (error) =>
                toast.error(errorMessage(error, 'We could not submit this job. Try again.')),
            })
          }
        >
          Submit for review
        </Button>
      </ActionBar>
    );
  }
  return null;
}

export function TicketDetailPage() {
  const id = parseTicketId(useParams().id);
  const ticketQuery = useTicket(id);

  if (id === null) return <NotFoundPage text="That is not a ticket number." />;

  const header = (
    <PageHeader
      title={`ID ${id}`}
      backTo={ticketListPath()}
      backLabel="Back to tickets"
      actions={<CallUs compact />}
    />
  );

  if (ticketQuery.isPending) {
    return (
      <>
        {header}
        <DetailSkeleton />
      </>
    );
  }

  if (ticketQuery.isError) {
    const error = ticketQuery.error;
    const gone = isApiError(error, 'NOT_FOUND');
    const notMine = isApiError(error, 'FORBIDDEN');
    return (
      <>
        {header}
        {gone || notMine ? (
          <NotFoundPage
            text={
              notMine
                ? 'This ticket is not assigned to you, so its details are hidden.'
                : 'We could not find this ticket. Check the ID and try again.'
            }
          />
        ) : (
          <ErrorState
            error={error}
            what="this ticket"
            onRetry={() => void ticketQuery.refetch()}
            retrying={ticketQuery.isFetching}
          />
        )}
      </>
    );
  }

  const ticket = ticketQuery.data;
  const workflows = orderedWorkflows(ticket);
  const editable = isEditable(ticket.status);
  const current = nextAvailableStep(ticket)?.workflow;
  const collapsible = workflows.length > 1;

  return (
    <>
      {header}
      <main className="flex flex-1 flex-col gap-4 p-4 pb-6" data-testid="ticket-detail">
        <TicketNotices ticket={ticket} />
        <TicketSummaryCard ticket={ticket} />
        {workflows.map((workflow, index) => (
          <WorkflowSection
            // Re-mount when the active workflow moves on, so the right section opens.
            key={`${workflow.key}-${current ?? 'none'}`}
            ticket={ticket}
            workflow={workflow}
            number={index + 1}
            collapsible={collapsible}
            defaultOpen={current ? workflow.key === current : workflow.status !== 'LOCKED'}
            editable={editable}
          />
        ))}
      </main>
      <DetailAction ticket={ticket} />
    </>
  );
}
