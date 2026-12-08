import type { DeviceHealth, RelayCommand } from '@fsm/contract';
import type { RelayTestProgress, TicketStepRow } from '../../db/schema';

/**
 * The relay test of one ticket: the commands its tracker acknowledged since the ticket's
 * RELAY step last became available. Kept on the step row (`progress.relay`) while the step
 * is open, and copied into the step's evidence when it is completed.
 */

export const isRelayTestDone = (test: RelayTestProgress | null | undefined): boolean =>
  Boolean(test?.immobilisedAt && test.restoredAt);

/** Whether the command did what it says, going by the telemetry the gateway answered with. */
export function isAcknowledged(command: RelayCommand, after: DeviceHealth): boolean {
  return after.relay?.state === (command === 'IMMOBILISE' ? 'IMMOBILISED' : 'NORMAL');
}

/** An immobilise starts a new test; a restore finishes the one in progress, if there is one. */
export function nextRelayTest(
  current: RelayTestProgress | undefined,
  command: RelayCommand,
  at: string,
): RelayTestProgress | undefined {
  if (command === 'IMMOBILISE') return { immobilisedAt: at, restoredAt: null };
  return current ? { ...current, restoredAt: at } : undefined;
}

/**
 * Whether the relay test has passed on this ticket. Null when the ticket has no relay check,
 * in which case whatever the device itself reports is left as it is.
 */
export function relayTestOf(steps: TicketStepRow[]): boolean | null {
  const step = steps.find((s) => s.stepKey === 'RELAY' && s.status !== 'SKIPPED');
  if (!step) return null;
  return step.status === 'COMPLETED' || isRelayTestDone(step.progress?.relay);
}

/** Telemetry as a ticket shows it: `relay.testPassed` speaks for this ticket, not the device's past. */
export function withRelayTest(health: DeviceHealth, passed: boolean | null): DeviceHealth {
  if (passed === null || !health.relay) return health;
  return { ...health, relay: { ...health.relay, testPassed: passed } };
}
