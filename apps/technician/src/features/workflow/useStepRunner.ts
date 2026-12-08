import { stepDefinition, type StepInput, type StepKey, type TicketDetail } from '@fsm/contract';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/components/ui/toast';
import { useSubmitTicket } from '@/features/tickets/queries';
import { errorMessage } from '@/lib/errors';
import { paths } from '@/lib/paths';
import { allStepsFinished, findWorkflow, nextAvailableStep, orderedSteps } from '@/lib/ticket';
import { useCompleteStep, useStoreTicket } from './queries';
import type { StepProps } from './types';

/** Steps the server decides from live telemetry: worth saying out loud that they passed. */
const CHECK_STEPS: ReadonlySet<StepKey> = new Set([
  'CONNECTIVITY',
  'POWER_1',
  'POWER_2',
  'LOCATION',
  'RELAY',
  'CAMERA_CHECK',
  'FUEL_PAIRING',
  'FUEL_VERIFY',
]);

/**
 * Completes the current step and moves the technician on:
 *  - to the next step of the same workflow,
 *  - or, after a workflow's last step, to the "captured" screen before the next workflow,
 *  - or, after the ticket's last step, through submit to the success screen.
 */
export function useStepRunner<K extends StepKey>({ ticket, workflow }: StepProps, stepKey: K) {
  const navigate = useNavigate();
  const complete = useCompleteStep(ticket.id, workflow.key, stepKey);
  const submit = useSubmitTicket(ticket.id);
  const storeTicket = useStoreTicket();

  /**
   * Runs to the end even if this screen unmounts on the way (a realtime refetch can
   * flip the step to read-only first), which is why it awaits rather than using callbacks.
   */
  const advance = async (updated: TicketDetail) => {
    const steps = orderedSteps(findWorkflow(updated, workflow.key) ?? workflow);
    const wasLastStep = steps[steps.length - 1]?.key === stepKey;

    if (!wasLastStep) {
      if (CHECK_STEPS.has(stepKey)) toast.success(`${stepDefinition(stepKey).title} passed`);
      const next = nextAvailableStep(updated);
      storeTicket(updated);
      navigate(
        next && next.workflow === workflow.key
          ? paths.step(updated.id, next.workflow, next.step)
          : paths.ticket(updated.id),
        { replace: true },
      );
      return;
    }

    if (!allStepsFinished(updated)) {
      // Another workflow follows (e.g. the fuel sensor after the GPS installation).
      storeTicket(updated);
      navigate(paths.captured(updated.id, workflow.key), { replace: true });
      return;
    }

    try {
      await submit.mutateAsync();
      navigate(paths.success(updated.id), { replace: true });
    } catch (error) {
      // Every step is saved; only the hand-over failed. The ticket screen offers it again.
      storeTicket(updated);
      toast.error(
        errorMessage(error, 'Your work is saved, but we could not submit it. Try again.'),
      );
      navigate(paths.ticket(updated.id), { replace: true });
    }
  };

  const run = async (input: StepInput<K>, options?: { onSaved?: () => void }) => {
    let updated: TicketDetail;
    try {
      updated = await complete.mutateAsync(input);
    } catch {
      // The refusal is on `complete.error`, which the step screen renders.
      return;
    }
    options?.onSaved?.();
    await advance(updated);
  };

  return {
    /** Send the step's input. Navigation on success is handled here. */
    run: (input: StepInput<K>, options?: { onSaved?: () => void }) => void run(input, options),
    isPending: complete.isPending || submit.isPending,
    /** The API's refusal, if the last attempt failed. */
    error: complete.error,
    reset: complete.reset,
  };
}
