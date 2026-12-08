import { StepKey, WorkflowKey } from '@fsm/contract';

/** ":id" from the URL as a ticket number, or null when it is not one. */
export function parseTicketId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,9}$/.test(raw)) return null;
  return Number(raw);
}

/** ":workflow" from the URL. Accepts any letter case so hand-typed links still work. */
export function parseWorkflowKey(raw: string | undefined): WorkflowKey | null {
  const parsed = WorkflowKey.safeParse(raw?.toUpperCase());
  return parsed.success ? parsed.data : null;
}

export function parseStepKey(raw: string | undefined): StepKey | null {
  const parsed = StepKey.safeParse(raw?.toUpperCase());
  return parsed.success ? parsed.data : null;
}
