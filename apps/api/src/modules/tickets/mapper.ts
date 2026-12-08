import type {
  BoundDevice,
  Photo,
  TicketDetail,
  TicketEvent,
  TicketReview,
  TicketStep,
  TicketSummary,
  TicketWorkflow,
  WorkflowKey,
  WorkflowStatus,
} from '@fsm/contract';
import { type Actor, isStaff } from '../../core/auth';
import type { TicketRow, TicketStepRow } from '../../db/schema';

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

const isDone = (step: Pick<TicketStepRow, 'status'>): boolean =>
  step.status === 'COMPLETED' || step.status === 'SKIPPED';

export function toTicketSummary(
  ticket: TicketRow,
  assigneeName: string | null,
  viewer: Actor,
): TicketSummary {
  const mayCallOwner = isStaff(viewer) || ticket.assigneeId === viewer.id;
  return {
    id: ticket.id,
    type: ticket.type,
    plan: ticket.plan,
    status: ticket.status,
    vehicleNumber: ticket.vehicleNumber,
    city: ticket.city,
    state: ticket.state,
    dueDate: ticket.dueDate,
    foPhone: mayCallOwner ? ticket.foPhone : null,
    assigneeId: ticket.assigneeId,
    assigneeName,
    createdAt: ticket.createdAt.toISOString(),
    assignedAt: iso(ticket.assignedAt),
    closedAt: iso(ticket.closedAt),
  };
}

function toStep(row: TicketStepRow): TicketStep {
  return {
    key: row.stepKey,
    position: row.position,
    status: row.status,
    data: row.data ?? null,
    completedAt: iso(row.completedAt),
  };
}

/**
 * Group step rows into workflows. A workflow is COMPLETED when all its steps are done,
 * AVAILABLE when every workflow before it is completed, LOCKED otherwise.
 */
export function toWorkflows(rows: TicketStepRow[]): TicketWorkflow[] {
  const byWorkflow = new Map<WorkflowKey, TicketStepRow[]>();
  const ordered = [...rows].sort(
    (a, b) => a.workflowPosition - b.workflowPosition || a.position - b.position,
  );
  for (const row of ordered) {
    byWorkflow.set(row.workflow, [...(byWorkflow.get(row.workflow) ?? []), row]);
  }

  let earlierAllDone = true;
  const workflows: TicketWorkflow[] = [];
  for (const [key, steps] of byWorkflow) {
    const done = steps.every(isDone);
    const status: WorkflowStatus = done ? 'COMPLETED' : earlierAllDone ? 'AVAILABLE' : 'LOCKED';
    workflows.push({
      key,
      position: steps[0]?.workflowPosition ?? workflows.length + 1,
      status,
      steps: steps.map(toStep),
    });
    earlierAllDone = earlierAllDone && done;
  }
  return workflows;
}

export interface TicketDetailParts {
  ticket: TicketRow;
  assigneeName: string | null;
  cro: { name: string; phone: string | null; email: string | null } | null;
  steps: TicketStepRow[];
  photos: Photo[];
  devices: BoundDevice[];
  review: TicketReview | null;
  events: TicketEvent[];
  saleId: number | null;
}

export function toTicketDetail(parts: TicketDetailParts, viewer: Actor): TicketDetail {
  const { ticket, cro } = parts;
  return {
    ...toTicketSummary(ticket, parts.assigneeName, viewer),
    dispatchMode: ticket.dispatchMode,
    saleId: parts.saleId,
    foName: ticket.foName,
    appointmentFrom: ticket.appointmentFrom,
    appointmentTo: ticket.appointmentTo,
    streetAddress: ticket.streetAddress,
    croName: cro?.name ?? null,
    croContact: cro?.phone ?? cro?.email ?? null,
    relayInstallation: ticket.relayInstallation,
    serviceChargeApplicable: ticket.serviceChargeApplicable,
    issueDescription: ticket.issueDescription,
    existingDeviceIdentifier: ticket.existingDeviceIdentifier,
    workflows: toWorkflows(parts.steps),
    photos: parts.photos,
    devices: parts.devices,
    review: parts.review,
    events: parts.events,
  };
}
