import { stepDefinition, WORKFLOW_LABEL, WORKFLOW_SHORT } from '@fsm/contract';
import { RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { NotFoundPage } from '@/app/NotFoundPage';
import { IconButton } from '@/components/ui/Button';
import { CallUs } from '@/components/ui/CallLink';
import { PageHeader } from '@/components/ui/Screen';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/States';
import { Stepper, type StepperItem } from '@/components/ui/Stepper';
import { toast } from '@/components/ui/toast';
import { useTicket } from '@/features/tickets/queries';
import { isApiError } from '@/lib/errors';
import { parseStepKey, parseTicketId, parseWorkflowKey } from '@/lib/params';
import { paths } from '@/lib/paths';
import { findWorkflow, isEditable, orderedSteps } from '@/lib/ticket';
import { CompletedStep } from '../components/CompletedStep';
import { STEP_SCREEN } from '../components/steps';
import { useReloadTicket } from '../queries';

function ReloadButton({ ticketId }: { ticketId: number }) {
  const { reload, reloading } = useReloadTicket(ticketId);
  return (
    <IconButton label="Reload" data-testid="step-reload" onClick={() => void reload()}>
      <RefreshCw
        size={22}
        strokeWidth={2}
        aria-hidden="true"
        className={reloading ? 'animate-spin' : undefined}
      />
    </IconButton>
  );
}

/** Says why the technician landed back on the ticket instead of the step they asked for. */
function LockedRedirect({ to, reason }: { to: string; reason: string }) {
  useEffect(() => {
    toast.info(reason);
  }, [reason]);
  return <Navigate to={to} replace />;
}

function StepSkeleton() {
  return (
    <div role="status" aria-label="Loading step" className="flex flex-col gap-4 p-4">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-40 w-full rounded-card" />
      <Skeleton className="h-28 w-full rounded-card" />
    </div>
  );
}

/** One route per step: /tickets/:id/:workflow/:step */
export function StepPage() {
  const params = useParams();
  const ticketId = parseTicketId(params.id);
  const workflowKey = parseWorkflowKey(params.workflow);
  const stepKey = parseStepKey(params.step);
  const ticketQuery = useTicket(ticketId);

  if (ticketId === null || workflowKey === null || stepKey === null) {
    return (
      <NotFoundPage text="This step does not exist. Open the ticket and pick a step from its list." />
    );
  }

  const ticket = ticketQuery.data;
  const title = ticket
    ? `${ticket.vehicleNumber} ${WORKFLOW_SHORT[workflowKey]}`
    : WORKFLOW_SHORT[workflowKey];
  const actions = (
    <>
      <ReloadButton ticketId={ticketId} />
      <CallUs compact />
    </>
  );

  if (!ticket) {
    const error = ticketQuery.error;
    return (
      <>
        <PageHeader
          title={title}
          backTo={paths.ticket(ticketId)}
          backLabel="Back to ticket"
          actions={actions}
        />
        {ticketQuery.isPending ? (
          <StepSkeleton />
        ) : isApiError(error, 'NOT_FOUND') || isApiError(error, 'FORBIDDEN') ? (
          <NotFoundPage text="We could not open this ticket. It may not be assigned to you." />
        ) : (
          <ErrorState
            error={error}
            what="this step"
            onRetry={() => void ticketQuery.refetch()}
            retrying={ticketQuery.isFetching}
          />
        )}
      </>
    );
  }

  const workflow = findWorkflow(ticket, workflowKey);
  const step = workflow?.steps.find((s) => s.key === stepKey);
  if (!workflow || !step) {
    return (
      <>
        <PageHeader title={title} backTo={paths.ticket(ticketId)} backLabel="Back to ticket" />
        <NotFoundPage text="This step is not part of this ticket. Open the ticket and pick a step from its list." />
      </>
    );
  }

  if (step.status === 'LOCKED') {
    return (
      <LockedRedirect
        to={paths.ticket(ticketId)}
        reason={`${stepDefinition(stepKey).title} is locked. Finish the earlier steps first`}
      />
    );
  }
  if (step.status === 'SKIPPED') {
    return (
      <LockedRedirect
        to={paths.ticket(ticketId)}
        reason={`${stepDefinition(stepKey).title} is not required on this ticket`}
      />
    );
  }

  const stepperItems: StepperItem[] = orderedSteps(workflow).map((s) => ({
    key: s.key,
    label: stepDefinition(s.key).short,
    state:
      s.key === stepKey
        ? 'current'
        : s.status === 'COMPLETED'
          ? 'done'
          : s.status === 'SKIPPED'
            ? 'skipped'
            : 'upcoming',
    href:
      s.key !== stepKey && s.status === 'COMPLETED'
        ? paths.step(ticketId, workflowKey, s.key)
        : undefined,
  }));

  const readOnly = step.status === 'COMPLETED' || !isEditable(ticket.status);
  const StepScreen = STEP_SCREEN[stepKey];

  return (
    <>
      <PageHeader
        title={title}
        backTo={paths.ticket(ticketId)}
        backLabel="Back to ticket"
        actions={actions}
      >
        <Stepper items={stepperItems} label={`${WORKFLOW_LABEL[workflowKey]} steps`} />
      </PageHeader>
      {readOnly ? (
        <CompletedStep ticket={ticket} workflow={workflow} step={step} />
      ) : (
        // Keyed so local form state never leaks from one step (or ticket) into the next.
        <StepScreen
          key={`${ticketId}-${workflowKey}-${stepKey}`}
          ticket={ticket}
          workflow={workflow}
          step={step}
        />
      )}
    </>
  );
}
