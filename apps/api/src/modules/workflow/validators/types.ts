import type { StepInput, StepKey, WorkflowKey } from '@fsm/contract';
import type { Actor } from '../../../core/auth';
import type { Ctx } from '../../../core/context';
import type { TicketRow, TicketStepRow } from '../../../db/schema';

export interface StepEnv<K extends StepKey> {
  ctx: Ctx;
  actor: Actor;
  ticket: TicketRow;
  workflow: WorkflowKey;
  /** Already parsed with `STEP_INPUT[step]`. */
  input: StepInput<K>;
  /** Every step row of the ticket, for validators that build on an earlier step's data. */
  steps: TicketStepRow[];
}

export interface StepOutcome {
  /** Stored on the step row: the input plus whatever evidence the validator gathered. */
  data: Record<string, unknown>;
  /**
   * Runs inside the step's transaction, after the ticket is locked and before the step is
   * marked completed: writes that must commit together with the step (binding a device), and
   * a second look at anything another request could have changed since the validator ran.
   * Throwing here rolls the step back.
   */
  commit?: (tx: Ctx) => Promise<void>;
}

/**
 * Decides whether a step passes. Throws an AppError when it does not.
 * Runs outside any transaction, so it may call the device gateway.
 */
export type StepValidator<K extends StepKey> = (env: StepEnv<K>) => Promise<StepOutcome>;
