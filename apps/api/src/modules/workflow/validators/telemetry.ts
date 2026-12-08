import { type DeviceHealth, haversineMetres, RULES } from '@fsm/contract';
import type { Clock } from '../../../core/clock';
import { checkFailed } from '../../../core/errors';
import type { RelayTestProgress } from '../../../db/schema';
import { loadSteps } from '../../tickets/detail';
import { requireTrackerHealth } from '../devices';
import { isRelayTestDone, withRelayTest } from '../relay-test';
import type { StepOutcome, StepValidator } from './types';

const FRESH_MINUTES = Math.round(RULES.telemetryFreshSeconds / 60);

const OFFLINE = 'Device is offline. Check the power connection and network signal, then reload.';
const STALE = `No data received from the device in the last ${FRESH_MINUTES} minutes. Keep it powered and reload.`;

export function isFresh(timestamp: string | null, clock: Clock): boolean {
  if (!timestamp) return false;
  const ageMs = clock.now().getTime() - new Date(timestamp).getTime();
  return ageMs <= RULES.telemetryFreshSeconds * 1000;
}

/**
 * The guard every telemetry check starts with: a reading is evidence only if the device is
 * online and sent it within `RULES.telemetryFreshSeconds`. What it reported last week, or
 * before it lost power, proves nothing about the vehicle as it stands now.
 */
export function liveFailures(health: DeviceHealth, clock: Clock): string[] {
  if (!health.online) return [OFFLINE];
  return isFresh(health.lastPacketAt, clock) ? [] : [STALE];
}

function formatDistance(metres: number): string {
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`;
}

/** Pass with the telemetry snapshot as evidence, or fail with every unmet condition. */
export function passOrFail(
  failures: string[],
  health: DeviceHealth,
  clock: Clock,
  extra: Record<string, unknown> = {},
): StepOutcome {
  if (failures.length > 0) throw checkFailed(failures);
  return { data: { ...extra, health, checkedAt: clock.now().toISOString() } };
}

function powerFailures(health: DeviceHealth, wantIgnition: boolean, clock: Clock): string[] {
  const failures = liveFailures(health, clock);
  if (!health.powerConnected) {
    failures.push('Main power is not connected. Check the power wire and the fuse, then reload.');
  }
  if (wantIgnition && !health.ignition) {
    failures.push('Ignition is OFF. Turn the key on and reload.');
  }
  if (!wantIgnition && health.ignition) {
    failures.push('Ignition is still ON. Turn the key off and reload.');
  }
  return failures;
}

export const validateConnectivity: StepValidator<'CONNECTIVITY'> = async ({ ctx, ticket }) => {
  const health = await requireTrackerHealth(ctx, ticket);
  const failures = liveFailures(health, ctx.clock);
  if (!health.simVerified) {
    failures.push('SIM is not verified yet. Check that the SIM is seated properly, then reload.');
  }
  return passOrFail(failures, health, ctx.clock);
};

export const validatePower1: StepValidator<'POWER_1'> = async ({ ctx, ticket }) => {
  const health = await requireTrackerHealth(ctx, ticket);
  return passOrFail(powerFailures(health, false, ctx.clock), health, ctx.clock);
};

export const validatePower2: StepValidator<'POWER_2'> = async ({ ctx, ticket }) => {
  const health = await requireTrackerHealth(ctx, ticket);
  return passOrFail(powerFailures(health, true, ctx.clock), health, ctx.clock);
};

export const validateLocation: StepValidator<'LOCATION'> = async ({ ctx, ticket, input }) => {
  const health = await requireTrackerHealth(ctx, ticket);
  const failures = liveFailures(health, ctx.clock);
  if (!health.location) {
    failures.push(
      'Device has no GPS fix. Move the vehicle under open sky, wait a minute and reload.',
    );
    return passOrFail(failures, health, ctx.clock);
  }
  // No phone position (no location permission): the device having a fix is all we can check.
  if (!input.phone) return passOrFail(failures, health, ctx.clock);

  const distanceMetres = Math.round(haversineMetres(input.phone, health.location));
  if (distanceMetres > RULES.locationToleranceMetres) {
    failures.push(
      `Device location is ${formatDistance(distanceMetres)} from your phone. It must be within ${RULES.locationToleranceMetres} m. Stand next to the vehicle and reload.`,
    );
  }
  return passOrFail(failures, health, ctx.clock, { phone: input.phone, distanceMetres });
};

/**
 * The relay check is judged on what this ticket made the relay do: an immobilise and then a
 * restore, both acknowledged since the step last opened. A test the device passed on some
 * earlier job, or before a reviewer sent this one back, does not count.
 */
const STILL_IMMOBILISED = 'Vehicle is still immobilised. Tap Restore vehicle, then reload.';
const TEST_NOT_DONE =
  'Relay test is not complete. Tap Immobilise vehicle, try to start the engine, then tap Restore vehicle.';

function relayFailures(relay: DeviceHealth['relay'], test: RelayTestProgress | undefined) {
  if (!relay) return ['Device is not reporting a relay. Check the relay wiring and reload.'];
  if (relay.state !== 'NORMAL') return [STILL_IMMOBILISED];
  return isRelayTestDone(test) ? [] : [TEST_NOT_DONE];
}

export const validateRelay: StepValidator<'RELAY'> = async (env) => {
  const { ctx, ticket, workflow, input, steps } = env;
  const isRelayStep = (s: (typeof steps)[number]) =>
    s.workflow === workflow && s.stepKey === 'RELAY';
  const health = await requireTrackerHealth(ctx, ticket);
  const test = steps.find(isRelayStep)?.progress?.relay;
  const failures = [...liveFailures(health, ctx.clock), ...relayFailures(health.relay, test)];
  const outcome = passOrFail(failures, withRelayTest(health, true), ctx.clock, {
    ...input,
    relayCommands: test,
  });
  return {
    ...outcome,
    // An immobilise sent while this request was in flight starts a new test: look again.
    commit: async (tx) => {
      const current = (await loadSteps(tx.db, ticket.id)).find(isRelayStep);
      if (!isRelayTestDone(current?.progress?.relay)) throw checkFailed([STILL_IMMOBILISED]);
    },
  };
};

function cameraFailures(camera: DeviceHealth['camera']): string[] {
  if (!camera) return ['Device is not reporting camera status. Check the camera cable and reload.'];
  const failures: string[] = [];
  if (!camera.roadOk) {
    failures.push('Road camera is not streaming. Check its cable and lens cover, then reload.');
  }
  if (!camera.cabinOk) {
    failures.push('Cabin camera is not streaming. Check its cable, then reload.');
  }
  if (!camera.sdCardOk) {
    failures.push('Memory card is missing or faulty. Reseat or replace it, then reload.');
  }
  return failures;
}

export const validateCameraCheck: StepValidator<'CAMERA_CHECK'> = async (env) => {
  const { ctx, ticket, input } = env;
  const health = await requireTrackerHealth(ctx, ticket);
  const failures = [...liveFailures(health, ctx.clock), ...cameraFailures(health.camera)];
  return passOrFail(failures, health, ctx.clock, { ...input });
};
