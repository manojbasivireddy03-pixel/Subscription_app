import {
  EDITABLE_STATUSES,
  resolveWorkflows,
  STEP_INPUT,
  stepDefinition,
  type StepInput,
  type StepKey,
  type TicketDetail,
  WORKFLOW_LABEL,
  type WorkflowKey,
  workflowStepKeys,
} from '@fsm/contract';
import { and, eq, gt, inArray, or } from 'drizzle-orm';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { AppError, fieldError, invalidState, notFound } from '../../core/errors';
import { type TicketRow, tickets, ticketSteps, type TicketStepRow } from '../../db/schema';
import { notifyAdmins } from '../notifications/service';
import { notifyReviewChanged, notifyTicketUpdated } from '../realtime/notify';
import { assertEditable, lockTicket, requireEditableTicketOf } from '../tickets/access';
import { buildTicketDetail, loadSteps } from '../tickets/detail';
import { recordEvent } from '../tickets/timeline';
import { STEP_VALIDATORS, type StepOutcome } from './validators';

export interface StepTarget {
  workflow: WorkflowKey;
  step: StepKey;
}

const isDone = (step: TicketStepRow): boolean =>
  step.status === 'COMPLETED' || step.status === 'SKIPPED';

const isAfter = (step: TicketStepRow, other: TicketStepRow): boolean =>
  step.workflowPosition > other.workflowPosition ||
  (step.workflowPosition === other.workflowPosition && step.position > other.position);

/** "Power check 2 (GPS Installation)": how a step is named in messages and on the timeline. */
export const stepName = (step: Pick<TicketStepRow, 'workflow' | 'stepKey'>): string =>
  `${stepDefinition(step.stepKey).title} (${WORKFLOW_LABEL[step.workflow]})`;

const isStep = (target: StepTarget) => (row: TicketStepRow) =>
  row.workflow === target.workflow && row.stepKey === target.step;

export function stepRowFilter(step: Pick<TicketStepRow, 'ticketId' | 'workflow' | 'stepKey'>) {
  return and(
    eq(ticketSteps.ticketId, step.ticketId),
    eq(ticketSteps.workflow, step.workflow),
    eq(ticketSteps.stepKey, step.stepKey),
  );
}

/** Steps that do not apply to a ticket are skipped rather than left for the technician. */
function doesNotApply(step: TicketStepRow, ticket: TicketRow): boolean {
  return step.stepKey === 'RELAY' && !ticket.relayInstallation;
}

/**
 * Create the step rows for a new ticket from the contract's workflow definitions:
 * the first step of the first workflow is AVAILABLE, everything else LOCKED.
 */
export async function materialiseSteps(
  ctx: Ctx,
  ticket: Pick<TicketRow, 'id' | 'type' | 'plan'>,
): Promise<void> {
  const rows = resolveWorkflows(ticket.type, ticket.plan).flatMap((workflow, w) =>
    workflowStepKeys(workflow, ticket.plan).map((stepKey, s) => ({
      ticketId: ticket.id,
      workflow,
      stepKey,
      workflowPosition: w + 1,
      position: s + 1,
      status: w === 0 && s === 0 ? ('AVAILABLE' as const) : ('LOCKED' as const),
    })),
  );
  await ctx.db.insert(ticketSteps).values(rows);
}

/** LOCKED answers STEP_LOCKED and names what to do first; a finished step answers INVALID_STATE. */
export function assertStepAvailable(step: TicketStepRow, steps: TicketStepRow[]): void {
  if (step.status === 'AVAILABLE') return;
  if (step.status === 'LOCKED') {
    const next = steps.find((s) => s.status === 'AVAILABLE');
    const hint = next ? `Complete "${stepName(next)}" first` : 'Complete the earlier steps first';
    throw new AppError('STEP_LOCKED', `${hint}.`);
  }
  throw invalidState(
    step.status === 'SKIPPED'
      ? 'This step does not apply to this ticket'
      : 'This step is already completed',
  );
}

export function requireStepRow(steps: TicketStepRow[], target: StepTarget): TicketStepRow {
  const step = steps.find(isStep(target));
  if (!step) throw notFound('This ticket has no such step');
  return step;
}

function runValidator<K extends StepKey>(
  step: K,
  rawInput: unknown,
  env: { ctx: Ctx; actor: Actor; ticket: TicketRow; workflow: WorkflowKey; steps: TicketStepRow[] },
): Promise<StepOutcome> {
  // An empty body and `{}` mean the same thing for steps that take no input.
  const input = STEP_INPUT[step].parse(rawInput ?? {}) as StepInput<K>;
  return STEP_VALIDATORS[step]({ ...env, input });
}

async function markCompleted(tx: Ctx, step: TicketStepRow, data: StepOutcome['data']) {
  const updated = await tx.db
    .update(ticketSteps)
    .set({ status: 'COMPLETED', data, progress: null, completedAt: tx.clock.now() })
    .where(and(stepRowFilter(step), eq(ticketSteps.status, 'AVAILABLE')))
    .returning({ stepKey: ticketSteps.stepKey });
  // Zero rows means a second request for the same step got here first.
  if (updated.length === 0) throw invalidState('This step is already completed');
}

/** Open the next step that applies, skipping the ones that do not. Crosses into the next workflow. */
async function unlockFollowing(tx: Ctx, ticket: TicketRow, completed: TicketStepRow) {
  const later = (await loadSteps(tx.db, ticket.id)).filter((step) => isAfter(step, completed));
  for (const step of later) {
    const skip = doesNotApply(step, ticket);
    await tx.db
      .update(ticketSteps)
      .set({ status: skip ? 'SKIPPED' : 'AVAILABLE' })
      .where(stepRowFilter(step));
    if (!skip) return;
  }
}

/** The first completed step moves ASSIGNED to IN_PROGRESS. REWORK stays REWORK until resubmitted. */
async function markStarted(tx: Ctx, ticket: TicketRow): Promise<TicketRow> {
  const now = tx.clock.now();
  const starting = ticket.status === 'ASSIGNED';
  const [updated] = await tx.db
    .update(tickets)
    .set(starting ? { status: 'IN_PROGRESS', startedAt: now, updatedAt: now } : { updatedAt: now })
    .where(eq(tickets.id, ticket.id))
    .returning();
  return updated ?? ticket;
}

/**
 * Complete one workflow step: guard, parse the input, run the step's validator, then store
 * the result and unlock what follows in a single transaction. A validator that depends on
 * rows another request can change (photos, the device being bound) checks them again in its
 * `commit`, which runs in that transaction after the ticket is locked.
 */
export async function completeStep(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  target: StepTarget,
  rawInput: unknown,
): Promise<TicketDetail> {
  const ticket = await requireEditableTicketOf(ctx.db, actor, ticketId);
  const steps = await loadSteps(ctx.db, ticketId);
  const step = requireStepRow(steps, target);
  assertStepAvailable(step, steps);

  const outcome = await runValidator(target.step, rawInput, {
    ctx,
    actor,
    ticket,
    workflow: target.workflow,
    steps,
  });

  return inTransaction(ctx, async (tx) => {
    // The validator may have taken a while: make sure the ticket was not cancelled meanwhile.
    const current = await lockTicket(tx.db, ticketId);
    assertEditable(current);
    await outcome.commit?.(tx);
    await markCompleted(tx, step, outcome.data);
    await unlockFollowing(tx, current, step);
    const updated = await markStarted(tx, current);
    await recordEvent(tx, ticket.id, 'STEP_COMPLETED', actor.id, `Completed ${stepName(step)}`);
    notifyTicketUpdated(tx, updated);
    return buildTicketDetail(tx, updated, actor);
  });
}

/** Send a finished job to the IoT team. Every step must be completed or skipped. */
export async function submitTicket(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
): Promise<TicketDetail> {
  return inTransaction(ctx, async (tx) => {
    const ticket = await requireEditableTicketOf(tx.db, actor, ticketId);
    const pending = (await loadSteps(tx.db, ticketId)).filter((step) => !isDone(step));
    if (pending[0]) {
      throw invalidState(
        `Finish every step before submitting. Still to do: ${stepName(pending[0])}.`,
      );
    }

    const now = tx.clock.now();
    const [updated] = await tx.db
      .update(tickets)
      .set({ status: 'IN_REVIEW', submittedAt: now, updatedAt: now })
      .where(and(eq(tickets.id, ticketId), inArray(tickets.status, [...EDITABLE_STATUSES])))
      .returning();
    if (!updated) throw invalidState('This ticket was already submitted');

    const message =
      ticket.status === 'REWORK' ? 'Resubmitted after rework' : 'Submitted for IoT review';
    await recordEvent(tx, ticketId, 'SUBMITTED', actor.id, message);
    await notifyAdmins(tx, {
      kind: 'JOB_SUBMITTED',
      title: `${updated.vehicleNumber} is ready for review`,
      body: `${actor.name} ${ticket.status === 'REWORK' ? 'resubmitted the job after rework' : 'finished the job and submitted it'}.`,
      ticketId,
    });
    notifyTicketUpdated(tx, updated);
    notifyReviewChanged(tx);
    return buildTicketDetail(tx, updated, actor);
  });
}

function lastPhotosStep(steps: TicketStepRow[]): TicketStepRow | undefined {
  return steps.filter((step) => step.stepKey === 'PHOTOS').at(-1);
}

/**
 * Send a ticket back for rework: `from` (default: the last workflow's photos step) becomes
 * AVAILABLE and every later step LOCKED. Captured data stays on the rows so the technician
 * can see what they sent; progress towards a check (relay commands already acknowledged) is
 * wiped, so the check has to be earned again. Returns the reopened step.
 */
export async function reopenSteps(
  tx: Ctx,
  ticketId: number,
  from: StepTarget | undefined,
): Promise<TicketStepRow> {
  const steps = await loadSteps(tx.db, ticketId);
  const target = from ? steps.find(isStep(from)) : lastPhotosStep(steps);
  if (!target) throw fieldError('reopenFrom', 'That step is not part of this ticket');
  if (target.status === 'SKIPPED') {
    throw fieldError('reopenFrom', 'That step was skipped on this ticket and cannot be redone');
  }

  await tx.db
    .update(ticketSteps)
    .set({ status: 'AVAILABLE', progress: null, completedAt: null })
    .where(stepRowFilter(target));
  await tx.db
    .update(ticketSteps)
    .set({ status: 'LOCKED', progress: null, completedAt: null })
    .where(
      and(
        eq(ticketSteps.ticketId, ticketId),
        or(
          gt(ticketSteps.workflowPosition, target.workflowPosition),
          and(
            eq(ticketSteps.workflowPosition, target.workflowPosition),
            gt(ticketSteps.position, target.position),
          ),
        ),
      ),
    );
  return target;
}
