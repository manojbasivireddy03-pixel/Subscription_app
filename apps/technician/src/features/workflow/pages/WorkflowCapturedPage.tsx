import { stepDefinition, WORKFLOW_LABEL, WORKFLOW_SHORT, type WorkflowKey } from '@fsm/contract';
import { ArrowRight, Check } from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { NotFoundPage } from '@/app/NotFoundPage';
import { buttonClasses } from '@/components/ui/Button';
import { ActionBar } from '@/components/ui/Screen';
import { Spinner } from '@/components/ui/Spinner';
import { useTicket } from '@/features/tickets/queries';
import { parseTicketId, parseWorkflowKey } from '@/lib/params';
import { paths } from '@/lib/paths';
import { findWorkflow, nextAvailableStep, workflowAfter } from '@/lib/ticket';

/** "GPS installation captured", "Service steps captured" */
function capturedHeadline(workflow: WorkflowKey): string {
  return workflow === 'SERVICE'
    ? 'Service steps captured'
    : `${WORKFLOW_SHORT[workflow]} installation captured`;
}

/** The pause between two workflows of one ticket: the first is saved, the next begins. */
export function WorkflowCapturedPage() {
  const params = useParams();
  const ticketId = parseTicketId(params.id);
  const workflowKey = parseWorkflowKey(params.workflow);
  const ticketQuery = useTicket(ticketId);

  if (ticketId === null || workflowKey === null) return <NotFoundPage />;
  if (ticketQuery.isPending) {
    return (
      <main className="flex flex-1 items-center justify-center" role="status" aria-label="Loading">
        <Spinner size={28} className="text-brand-600" />
      </main>
    );
  }

  const ticket = ticketQuery.data;
  const workflow = ticket ? findWorkflow(ticket, workflowKey) : undefined;
  // Only meaningful straight after finishing this workflow; otherwise the ticket knows best.
  if (!ticket || !workflow || workflow.status !== 'COMPLETED') {
    return <Navigate to={paths.ticket(ticketId)} replace />;
  }

  const following = workflowAfter(ticket, workflowKey);
  const next = nextAvailableStep(ticket);

  return (
    <>
      <main
        className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-12 text-center"
        data-testid="workflow-captured"
      >
        <div
          aria-hidden="true"
          className="flex size-20 animate-pop-in items-center justify-center rounded-full bg-success text-white"
        >
          <Check size={40} strokeWidth={3} />
        </div>
        <div>
          <p className="id-text text-label font-semibold text-muted">{ticket.vehicleNumber}</p>
          <h1
            className="mt-1 text-2xl font-extrabold text-ink"
            data-testid="workflow-captured-title"
          >
            {capturedHeadline(workflowKey)}
          </h1>
          {following && (
            <p className="mt-2 text-body text-ink-soft">
              Next: {WORKFLOW_LABEL[following.key]}
              {next && next.workflow === following.key
                ? `, starting with ${stepDefinition(next.step).title.toLowerCase()}.`
                : '.'}
            </p>
          )}
        </div>
      </main>
      <ActionBar>
        <Link
          to={next ? paths.step(ticketId, next.workflow, next.step) : paths.ticket(ticketId)}
          replace
          data-testid="step-primary"
          className={buttonClasses({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          <span className="min-w-0 truncate">
            {/* The short name: the full one does not fit beside the arrow on a 360 px phone. */}
            {next && following ? `Continue to ${WORKFLOW_SHORT[following.key]}` : 'Back to ticket'}
          </span>
          <ArrowRight size={20} strokeWidth={2} aria-hidden="true" className="shrink-0" />
        </Link>
      </ActionBar>
    </>
  );
}
