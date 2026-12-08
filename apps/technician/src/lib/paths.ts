import type { StepKey, WorkflowKey } from '@fsm/contract';

/** Every in-app URL, so links, redirects and tests agree on one shape. */
export const paths = {
  login: '/login',
  /** Opened from the password email; must match the API's link. */
  resetPassword: '/reset-password',
  forgotPassword: '/forgot-password',
  tickets: '/tickets',
  inventory: '/inventory',
  account: '/account',
  notifications: '/notifications',
  ticket: (id: number) => `/tickets/${id}`,
  step: (id: number, workflow: WorkflowKey, step: StepKey) => `/tickets/${id}/${workflow}/${step}`,
  /** Shown between two workflows of the same ticket. */
  captured: (id: number, workflow: WorkflowKey) => `/tickets/${id}/${workflow}/captured`,
  success: (id: number) => `/tickets/${id}/success`,
} as const;
