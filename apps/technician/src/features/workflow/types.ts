import type { TicketDetail, TicketStep, TicketWorkflow } from '@fsm/contract';

/** What every step screen is given: the ticket, the workflow it is in and the step itself. */
export interface StepProps {
  ticket: TicketDetail;
  workflow: TicketWorkflow;
  step: TicketStep;
}
