import type { DeviceHealth, RelayCommand } from '@fsm/contract';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { databaseFailure } from '../../core/error-handler';
import { AppError, checkFailed, invalidState } from '../../core/errors';
import { type TicketRow, ticketSteps } from '../../db/schema';
import {
  assertAssignee,
  assertCanView,
  assertEditable,
  isEditable,
  lockTicket,
  requireEditableTicketOf,
  requireTicket,
} from '../tickets/access';
import { loadSteps } from '../tickets/detail';
import { requireTrackerHealth, trackerIdentifierOf } from './devices';
import { assertStepAvailable, stepRowFilter } from './engine';
import { isAcknowledged, nextRelayTest, relayTestOf, withRelayTest } from './relay-test';
import { fuelBasicDetails } from './validators/fuel';

function assertReachable(health: DeviceHealth, action: string): void {
  if (health.online) return;
  throw checkFailed([
    `Device is offline, so ${action}. Check the power connection and network signal, then try again.`,
  ]);
}

/** Cutting the ignition line of a running engine is how a moving vehicle loses power. */
function assertIgnitionOff(health: DeviceHealth): void {
  if (!health.ignition) return;
  throw checkFailed([
    'Ignition is ON. Park the vehicle, turn the key off, then tap Immobilise vehicle again.',
  ]);
}

/** Telemetry of the ticket's tracker, with the relay test reported as it stands on this ticket. */
async function ticketHealth(ctx: Ctx, ticketId: number, health: DeviceHealth) {
  return withRelayTest(health, relayTestOf(await loadSteps(ctx.db, ticketId)));
}

/** "Reload": the live telemetry of the ticket's tracker. Staff, or the assignee. */
export async function getDeviceHealth(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
): Promise<DeviceHealth> {
  const ticket = await requireTicket(ctx.db, ticketId);
  assertCanView(actor, ticket);
  return ticketHealth(ctx, ticketId, await requireTrackerHealth(ctx, ticket));
}

/**
 * Note an acknowledged relay command on the ticket's relay step, which is what the relay
 * check is later judged on. Only while that step is open: a restore sent from a cancelled
 * or finished ticket puts the vehicle right without becoming evidence of anything.
 */
async function recordRelayTest(
  ctx: Ctx,
  ticketId: number,
  command: RelayCommand,
  after: DeviceHealth,
): Promise<void> {
  if (!isAcknowledged(command, after)) return;
  await inTransaction(ctx, async (tx) => {
    const ticket = await lockTicket(tx.db, ticketId);
    const steps = await loadSteps(tx.db, ticketId);
    const step = steps.find((s) => s.stepKey === 'RELAY');
    if (!isEditable(ticket.status) || step?.status !== 'AVAILABLE') return;

    const relay = nextRelayTest(step.progress?.relay, command, tx.clock.now().toISOString());
    if (!relay) return;
    await tx.db
      .update(ticketSteps)
      .set({ progress: { ...step.progress, relay } })
      .where(stepRowFilter(step));
  });
}

/** The ticket's tracker, if its relay is holding the vehicle immobilised right now. */
async function immobilisedTrackerOf(ctx: Ctx, ticket: TicketRow): Promise<DeviceHealth | null> {
  const identifier = await trackerIdentifierOf(ctx.db, ticket);
  const health = identifier ? await ctx.gateway.getHealth(identifier) : null;
  return health?.relay?.state === 'IMMOBILISED' ? health : null;
}

async function sendAndRecord(
  ctx: Ctx,
  ticketId: number,
  health: DeviceHealth,
  command: RelayCommand,
): Promise<DeviceHealth> {
  assertReachable(health, 'the relay command cannot reach it');
  if (command === 'IMMOBILISE') assertIgnitionOff(health);
  const after = await ctx.gateway.sendRelayCommand(health.identifier, command);
  await recordRelayTest(ctx, ticketId, command, after);
  return ticketHealth(ctx, ticketId, after);
}

/**
 * Immobilise or restore through the relay. Immobilising belongs to the relay check: the
 * step must be the current one and the ignition off. Restoring an immobilised vehicle is
 * open to the assignee at any time, whatever became of the step or the ticket, so a
 * vehicle can never be left cut off with nobody allowed to bring it back.
 */
export async function sendRelayCommand(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  command: RelayCommand,
): Promise<DeviceHealth> {
  const ticket = await requireTicket(ctx.db, ticketId);
  assertAssignee(actor, ticket);
  if (command === 'MOBILISE') {
    const immobilised = await immobilisedTrackerOf(ctx, ticket);
    if (immobilised) return sendAndRecord(ctx, ticketId, immobilised, command);
  }

  assertEditable(ticket);
  const steps = await loadSteps(ctx.db, ticketId);
  const relayStep = steps.find((step) => step.stepKey === 'RELAY');
  if (!relayStep) throw invalidState('This ticket has no relay check');
  assertStepAvailable(relayStep, steps);

  return sendAndRecord(ctx, ticketId, await requireTrackerHealth(ctx, ticket), command);
}

export type RestoreOutcome =
  | { outcome: 'NOT_IMMOBILISED' }
  | { outcome: 'RESTORED' | 'STILL_IMMOBILISED'; identifier: string };

/** Why the gateway call failed, for the log. A failed query is named without its values. */
const reason = (error: unknown): string =>
  databaseFailure(error)?.message ?? (error instanceof Error ? error.message : 'no reason given');

/**
 * Called when a ticket stops being worked on (cancel): if its tracker is holding the vehicle
 * immobilised, send the restore. Reports what happened instead of throwing, because the
 * caller's own action has already gone through.
 */
export async function restoreIfImmobilised(ctx: Ctx, ticket: TicketRow): Promise<RestoreOutcome> {
  let immobilised: DeviceHealth | null;
  try {
    immobilised = await immobilisedTrackerOf(ctx, ticket);
  } catch (error) {
    ctx.log.warn(`Relay state of ticket ${ticket.id} could not be read: ${reason(error)}`);
    return { outcome: 'NOT_IMMOBILISED' };
  }
  if (!immobilised) return { outcome: 'NOT_IMMOBILISED' };

  const { identifier } = immobilised;
  try {
    const after = await ctx.gateway.sendRelayCommand(identifier, 'MOBILISE');
    const restored = isAcknowledged('MOBILISE', after);
    return { outcome: restored ? 'RESTORED' : 'STILL_IMMOBILISED', identifier };
  } catch (error) {
    ctx.log.warn(`Restore command for ${identifier} failed: ${reason(error)}`);
    return { outcome: 'STILL_IMMOBILISED', identifier };
  }
}

/** Pair the sensor from the Basic details step with the ticket's tracker. */
export async function pairFuelSensor(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
): Promise<DeviceHealth> {
  const ticket = await requireEditableTicketOf(ctx.db, actor, ticketId);
  const steps = await loadSteps(ctx.db, ticketId);
  const basic = steps.find((step) => step.stepKey === 'FUEL_BASIC');
  if (!basic) throw invalidState('This ticket has no fuel sensor to pair');
  if (basic.status !== 'COMPLETED') {
    throw new AppError('STEP_LOCKED', 'Complete the fuel sensor basic details before pairing.');
  }

  const details = fuelBasicDetails(steps);
  const health = await requireTrackerHealth(ctx, ticket);
  assertReachable(health, 'the sensor cannot be paired');
  const paired = await ctx.gateway.pairFuelSensor(
    health.identifier,
    details.sensorSerial,
    details.tankCapacityLitres,
  );
  return ticketHealth(ctx, ticketId, paired);
}
