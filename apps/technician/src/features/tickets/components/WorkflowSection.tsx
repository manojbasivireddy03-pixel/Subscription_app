import {
  stepDefinition,
  WORKFLOW_LABEL,
  type TicketDetail,
  type TicketStep,
  type TicketWorkflow,
} from '@fsm/contract';
import clsx from 'clsx';
import { Check, ChevronDown, ChevronRight, CircleCheck, Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '@/lib/paths';
import { orderedSteps } from '@/lib/ticket';

interface StepRowProps {
  ticket: TicketDetail;
  workflow: TicketWorkflow;
  step: TicketStep;
  index: number;
  editable: boolean;
}

/** One step: `Step n`, its title and its state as an icon plus words. */
function StepRow({ ticket, workflow, step, index, editable }: StepRowProps) {
  const title = stepDefinition(step.key).title;
  const testId = `step-${workflow.key}-${step.key}`;
  const caption = (
    <span className="min-w-0 flex-1">
      <span className="block text-label text-muted">Step {index + 1}</span>
      <span className="block truncate text-body font-semibold text-ink">{title}</span>
    </span>
  );
  const rowBase = 'flex min-h-16 items-center gap-3 px-4 py-2.5';

  if (step.status === 'COMPLETED') {
    return (
      <Link
        to={paths.step(ticket.id, workflow.key, step.key)}
        data-testid={testId}
        data-status={step.status}
        className={clsx(rowBase, 'active:bg-surface')}
      >
        {caption}
        <span className="flex shrink-0 items-center gap-1.5 text-label font-semibold text-success">
          <span className="flex size-6 items-center justify-center rounded-full bg-success text-white">
            <Check size={14} strokeWidth={3} aria-hidden="true" />
          </span>
          Done
        </span>
        <ChevronRight
          size={18}
          strokeWidth={2}
          aria-hidden="true"
          className="shrink-0 text-faint"
        />
      </Link>
    );
  }

  if (step.status === 'AVAILABLE' && editable) {
    return (
      <Link
        to={paths.step(ticket.id, workflow.key, step.key)}
        data-testid={testId}
        data-status={step.status}
        className={clsx(rowBase, 'bg-brand-50/60 active:bg-brand-50')}
      >
        {caption}
        <span className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-brand-600 px-4 text-body font-semibold text-white">
          {step.data ? 'Redo' : 'Start'}
        </span>
      </Link>
    );
  }

  if (step.status === 'SKIPPED') {
    return (
      <div data-testid={testId} data-status={step.status} className={rowBase}>
        {caption}
        <span className="shrink-0 rounded-full bg-sunken px-2.5 py-1 text-label font-semibold text-muted">
          Not required
        </span>
      </div>
    );
  }

  // LOCKED, or AVAILABLE on a ticket that can no longer be edited.
  return (
    <div
      data-testid={testId}
      data-status={step.status}
      aria-disabled="true"
      className={clsx(rowBase, 'bg-sunken/70')}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-label text-faint">Step {index + 1}</span>
        <span className="block truncate text-body font-semibold text-muted">{title}</span>
      </span>
      <Lock size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-faint" />
      <span className="sr-only">Locked until the earlier steps are done</span>
    </div>
  );
}

interface WorkflowSectionProps {
  ticket: TicketDetail;
  workflow: TicketWorkflow;
  /** 1 for the ticket's first workflow, 2 for the second. */
  number: number;
  /** With one workflow the list is always open; with two, each section collapses. */
  collapsible: boolean;
  defaultOpen: boolean;
  editable: boolean;
}

/** A workflow's steps as a list, under a header that says how far along it is. */
export function WorkflowSection({
  ticket,
  workflow,
  number,
  collapsible,
  defaultOpen,
  editable,
}: WorkflowSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  const steps = orderedSteps(workflow);
  const required = steps.filter((s) => s.status !== 'SKIPPED');
  const done = required.filter((s) => s.status === 'COMPLETED').length;
  const locked = workflow.status === 'LOCKED';
  const complete = workflow.status === 'COMPLETED';
  const expanded = !collapsible || open;

  const heading = (
    <>
      <span
        aria-hidden="true"
        className={clsx(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          complete && 'bg-success-soft text-success',
          locked && 'bg-sunken text-faint',
          !complete && !locked && 'bg-brand-50 text-brand-600',
        )}
      >
        {complete ? (
          <CircleCheck size={20} strokeWidth={2} />
        ) : locked ? (
          <Lock size={18} strokeWidth={2} />
        ) : (
          <span className="id-text text-label font-bold">{number}</span>
        )}
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span
          className={clsx('block truncate text-base font-bold', locked ? 'text-muted' : 'text-ink')}
        >
          {WORKFLOW_LABEL[workflow.key]}
        </span>
        <span className="block text-label text-muted">
          {locked
            ? 'Locked until the previous installation is finished'
            : `${done} of ${required.length} steps done`}
        </span>
      </span>
    </>
  );

  return (
    <section
      data-testid={`workflow-${workflow.key}`}
      data-status={workflow.status}
      className="overflow-hidden rounded-card bg-card shadow-card"
    >
      {collapsible ? (
        <h2>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            data-testid={`workflow-toggle-${workflow.key}`}
            onClick={() => setOpen((value) => !value)}
            className="flex min-h-16 w-full items-center gap-3 px-4 py-3 active:bg-surface"
          >
            {heading}
            <ChevronDown
              size={20}
              strokeWidth={2}
              aria-hidden="true"
              className={clsx('shrink-0 text-muted transition-transform', expanded && 'rotate-180')}
            />
          </button>
        </h2>
      ) : (
        <h2 className="flex min-h-16 items-center gap-3 px-4 py-3">{heading}</h2>
      )}

      {expanded && (
        <ol id={listId} className="divide-y divide-line border-t border-line">
          {steps.map((step, index) => (
            <li key={step.key}>
              <StepRow
                ticket={ticket}
                workflow={workflow}
                step={step}
                index={index}
                editable={editable}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
