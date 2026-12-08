import {
  EDITABLE_STATUSES,
  type StepKey,
  type TicketDetail,
  type TicketStatus,
  type TicketStep,
  type TicketWorkflow,
  type WorkflowKey,
} from '@fsm/contract';

export interface StepRef {
  workflow: WorkflowKey;
  step: StepKey;
}

export function isEditable(status: TicketStatus): boolean {
  return (EDITABLE_STATUSES as readonly TicketStatus[]).includes(status);
}

export function orderedWorkflows(ticket: TicketDetail): TicketWorkflow[] {
  return [...ticket.workflows].sort((a, b) => a.position - b.position);
}

export function orderedSteps(workflow: TicketWorkflow): TicketStep[] {
  return [...workflow.steps].sort((a, b) => a.position - b.position);
}

export function findWorkflow(ticket: TicketDetail, key: WorkflowKey): TicketWorkflow | undefined {
  return ticket.workflows.find((w) => w.key === key);
}

export function findStep(
  ticket: TicketDetail,
  workflow: WorkflowKey,
  step: StepKey,
): TicketStep | undefined {
  return findWorkflow(ticket, workflow)?.steps.find((s) => s.key === step);
}

/** The step the API says is next ("Start"), or null when nothing is waiting. */
export function nextAvailableStep(ticket: TicketDetail): StepRef | null {
  for (const workflow of orderedWorkflows(ticket)) {
    for (const step of orderedSteps(workflow)) {
      if (step.status === 'AVAILABLE') return { workflow: workflow.key, step: step.key };
    }
  }
  return null;
}

/** Every step is done or not required: the ticket can be sent for review. */
export function allStepsFinished(ticket: TicketDetail): boolean {
  return (
    ticket.workflows.length > 0 &&
    ticket.workflows.every((w) =>
      w.steps.every((s) => s.status === 'COMPLETED' || s.status === 'SKIPPED'),
    )
  );
}

export function isLastWorkflow(ticket: TicketDetail, key: WorkflowKey): boolean {
  const ordered = orderedWorkflows(ticket);
  return ordered[ordered.length - 1]?.key === key;
}

export function workflowAfter(ticket: TicketDetail, key: WorkflowKey): TicketWorkflow | undefined {
  const ordered = orderedWorkflows(ticket);
  const index = ordered.findIndex((w) => w.key === key);
  return index === -1 ? undefined : ordered[index + 1];
}

export function hasStarted(ticket: TicketDetail): boolean {
  return ticket.workflows.some((w) => w.steps.some((s) => s.status === 'COMPLETED'));
}

/**
 * Identifier of the tracker this ticket talks to: the device bound by the IMEI step,
 * or on a service ticket the one already on the vehicle. Fuel sensors ride on the tracker.
 */
export function trackerIdentifier(ticket: TicketDetail): string | null {
  const bound = ticket.devices.find((d) => d.type !== 'FUEL_SENSOR' && d.type !== 'RELAY');
  return bound?.identifier ?? ticket.existingDeviceIdentifier ?? null;
}

/** Read a field of a completed step's captured data without trusting its shape. */
export function capturedValue(step: TicketStep | undefined, key: string): unknown {
  return step?.data?.[key];
}
