import {
  EDITABLE_STATUSES,
  type Plan,
  requiredPhotoSlots,
  stepDefinition,
  type StepStatus,
  type TicketDetail,
  type TicketWorkflow,
  WORKFLOW_LABEL,
  type WorkflowStatus,
} from '@fsm/contract';
import clsx from 'clsx';
import { Check, Lock, Minus } from 'lucide-react';
import { formatDateTime } from '@/lib/format';
import { STEP_STATUS_LABEL } from '@/lib/labels';
import { describeStep, hasEvidence } from '../lib/evidence';
import { StepEvidenceView } from './StepEvidenceView';

/** Whether the technician can still work on the steps (the contract's editable statuses). */
function isLive(ticket: TicketDetail): boolean {
  return (EDITABLE_STATUSES as readonly string[]).includes(ticket.status);
}

function workflowStatusText(ticket: TicketDetail, status: WorkflowStatus, done: number): string {
  if (status === 'COMPLETED') return 'Finished';
  if (ticket.status === 'CANCELLED') return 'Not finished';
  if (status === 'LOCKED') return 'Locked until the workflow before it is finished';
  return done === 0 ? 'Not started' : 'In progress';
}

function StepNode({ status, live }: { status: StepStatus; live: boolean }) {
  const base = 'flex size-6 shrink-0 items-center justify-center rounded-full';
  switch (status) {
    case 'COMPLETED':
      return (
        <span className={clsx(base, 'bg-success text-white')}>
          <Check size={14} strokeWidth={3} aria-hidden="true" />
        </span>
      );
    case 'AVAILABLE':
      // Nobody is working on an unclaimed or cancelled ticket, so nothing is "next" there.
      return live ? (
        <span className={clsx(base, 'border-2 border-brand-600 bg-card')}>
          <span className="size-2 rounded-full bg-brand-600" />
        </span>
      ) : (
        <span className={clsx(base, 'border-2 border-faint bg-card')} />
      );
    case 'SKIPPED':
      return (
        <span className={clsx(base, 'bg-sunken text-muted')}>
          <Minus size={14} strokeWidth={2.5} aria-hidden="true" />
        </span>
      );
    case 'LOCKED':
      return (
        <span className={clsx(base, 'bg-sunken text-faint')}>
          <Lock size={12} strokeWidth={2.5} aria-hidden="true" />
        </span>
      );
  }
}

function photoProgress(ticket: TicketDetail, workflow: TicketWorkflow, plan: Plan): string {
  const required = requiredPhotoSlots(workflow.key, plan);
  const present = required.filter((slot) =>
    ticket.photos.some((photo) => photo.workflow === workflow.key && photo.slot === slot),
  ).length;
  return `${present} of ${required.length} required photos uploaded`;
}

/**
 * One workflow as a rail of steps: number, title, state and, for finished steps,
 * what was captured. Steps are a real sequence, so they are numbered.
 */
export function WorkflowSteps({
  ticket,
  workflow,
  columns = 3,
}: {
  ticket: TicketDetail;
  workflow: TicketWorkflow;
  columns?: 3 | 4;
}) {
  const steps = [...workflow.steps].sort((a, b) => a.position - b.position);
  const done = steps.filter((s) => s.status === 'COMPLETED' || s.status === 'SKIPPED').length;
  const live = isLive(ticket);

  return (
    <section
      aria-label={WORKFLOW_LABEL[workflow.key]}
      data-testid={`workflow-${workflow.key}`}
      data-status={workflow.status}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="text-[15px] font-bold text-ink">{WORKFLOW_LABEL[workflow.key]}</h4>
        <p className="text-[13px] text-muted">
          {workflowStatusText(ticket, workflow.status, done)}, {done} of {steps.length} steps done
        </p>
      </div>

      <ol className="mt-4">
        {steps.map((step, index) => {
          const definition = stepDefinition(step.key);
          const evidence = describeStep(step);
          const isLast = index === steps.length - 1;
          const muted = step.status === 'LOCKED' || step.status === 'SKIPPED';
          return (
            <li
              key={step.key}
              className="flex gap-3.5"
              data-testid={`step-${workflow.key}-${step.key}`}
              data-status={step.status}
            >
              <div className="flex flex-col items-center">
                <StepNode status={step.status} live={live} />
                {isLast ? null : (
                  <span
                    aria-hidden="true"
                    className={clsx(
                      'my-1 w-0.5 flex-1 rounded-full',
                      step.status === 'COMPLETED' ? 'bg-success/35' : 'bg-line',
                    )}
                  />
                )}
              </div>
              <div className={clsx('min-w-0 flex-1', isLast ? 'pb-0' : 'pb-5')}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <p className={clsx('text-sm font-semibold', muted ? 'text-muted' : 'text-ink')}>
                    <span className="mr-2 font-medium text-muted tabular-nums">
                      Step {index + 1}
                    </span>
                    {definition.title}
                  </p>
                  <p
                    className={clsx(
                      'text-[13px]',
                      step.status === 'AVAILABLE' && live
                        ? 'font-semibold text-brand-600'
                        : 'text-muted',
                    )}
                  >
                    {step.status === 'COMPLETED' && step.completedAt
                      ? `Done ${formatDateTime(step.completedAt)}`
                      : step.status === 'AVAILABLE' && !live
                        ? 'Not started'
                        : STEP_STATUS_LABEL[step.status]}
                  </p>
                </div>

                {step.key === 'PHOTOS' && step.status !== 'LOCKED' ? (
                  <p className="mt-1 text-[13px] text-ink-soft">
                    {photoProgress(ticket, workflow, ticket.plan)}
                  </p>
                ) : null}

                {hasEvidence(evidence) ? (
                  <div className="mt-2.5 rounded-control bg-surface px-3.5 py-3">
                    {step.status !== 'COMPLETED' ? (
                      <p className="mb-2.5 text-[13px] font-medium text-warning">
                        From the previous attempt. This step is being redone.
                      </p>
                    ) : null}
                    <StepEvidenceView evidence={evidence} columns={columns} />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
