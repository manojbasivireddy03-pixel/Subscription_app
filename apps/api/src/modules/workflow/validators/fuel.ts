import {
  calibrationProblem,
  DEVICE_TYPE_LABEL,
  type DeviceHealth,
  STEP_INPUT,
  type StepInput,
} from '@fsm/contract';
import type { Ctx } from '../../../core/context';
import { AppError, fieldError, invalidState } from '../../../core/errors';
import type { DeviceRow, TicketRow, TicketStepRow } from '../../../db/schema';
import {
  assertNotBoundElsewhere,
  bindDevice,
  boundFuelSensor,
  findDeviceByIdentifier,
  isHeldBy,
  isInstalledOnVehicle,
  requireTrackerHealth,
  requireTrackerIdentifier,
  trackerIdentifierOf,
} from '../devices';
import { isFresh, liveFailures, passOrFail } from './telemetry';
import type { StepValidator } from './types';

/** Tank details captured by the Basic details step; later fuel steps depend on them. */
export function fuelBasicDetails(steps: TicketStepRow[]): StepInput<'FUEL_BASIC'> {
  const basic = steps.find((s) => s.stepKey === 'FUEL_BASIC');
  const parsed = STEP_INPUT.FUEL_BASIC.safeParse(basic?.data);
  if (parsed.success) return parsed.data;
  throw invalidState('The fuel sensor basic details are missing. Complete that step first.');
}

/**
 * When the tracker is already paired with this sensor (rework, or a service visit), send it
 * the tank capacity again so the platform reports levels against the corrected figure.
 * A first-time install gets the capacity when the technician taps Pair device.
 */
async function resendCapacityIfPaired(
  ctx: Ctx,
  ticket: TicketRow,
  details: StepInput<'FUEL_BASIC'>,
): Promise<void> {
  const tracker = await trackerIdentifierOf(ctx.db, ticket);
  if (!tracker) return;
  const fuel = (await ctx.gateway.getHealth(tracker))?.fuel;
  if (!fuel?.paired || fuel.sensorSerial !== details.sensorSerial) return;
  await ctx.gateway.pairFuelSensor(tracker, details.sensorSerial, details.tankCapacityLitres);
}

export const validateFuelBasic: StepValidator<'FUEL_BASIC'> = async (env) => {
  const { ctx, actor, ticket, workflow, input } = env;

  const sensor = await findDeviceByIdentifier(ctx.db, input.sensorSerial);
  if (!sensor) {
    throw new AppError(
      'DEVICE_NOT_FOUND',
      `Sensor ${input.sensorSerial} is not in inventory. Check the serial number, or ask the admin to add it.`,
    );
  }
  if (sensor.type !== 'FUEL_SENSOR') {
    throw new AppError(
      'DEVICE_PLAN_MISMATCH',
      `${sensor.identifier} is a ${DEVICE_TYPE_LABEL[sensor.type]} device, not a fuel sensor. Enter the serial number printed on the sensor.`,
    );
  }
  const assertMayFit = (current: DeviceRow): void => {
    if (isInstalledOnVehicle(current, ticket) || isHeldBy(current, actor)) return;
    throw new AppError(
      'DEVICE_NOT_IN_INVENTORY',
      'This fuel sensor is not in your inventory. Add it from the Inventory tab, then try again.',
    );
  };
  assertMayFit(sensor);
  await assertNotBoundElsewhere(ctx.db, sensor, ticket.id);
  await resendCapacityIfPaired(ctx, ticket, input);

  return {
    data: { ...input },
    commit: (tx) =>
      bindDevice(tx, { ticketId: ticket.id, workflow, deviceId: sensor.id, assertMayFit }),
  };
};

function pairingFailures(
  fuel: DeviceHealth['fuel'],
  expectedSerial: string | undefined,
  fresh: boolean,
): string[] {
  if (!fuel?.paired) {
    return [
      'Fuel sensor is not paired with the GPS device. Tap Pair device and wait for a reading.',
    ];
  }
  if (expectedSerial && fuel.sensorSerial !== expectedSerial) {
    return [
      `GPS device is paired with a different sensor (${fuel.sensorSerial ?? 'unknown'}). Tap Pair device again.`,
    ];
  }
  if (fuel.raw === null) {
    return ['No reading from the fuel sensor yet. Check the sensor cable and reload.'];
  }
  if (!fresh) {
    return [
      'Sensor reading is more than 5 minutes old. Check that the GPS device is online and reload.',
    ];
  }
  return [];
}

export const validateFuelPairing: StepValidator<'FUEL_PAIRING'> = async ({ ctx, ticket }) => {
  const health = await requireTrackerHealth(ctx, ticket);
  const sensor = await boundFuelSensor(ctx.db, ticket.id);
  const live = liveFailures(health, ctx.clock);
  // A tracker that is not reporting explains an old sensor reading; say it once.
  const fresh = live.length > 0 || isFresh(health.fuel?.updatedAt ?? null, ctx.clock);
  const failures = [...live, ...pairingFailures(health.fuel, sensor?.identifier, fresh)];
  return passOrFail(failures, health, ctx.clock);
};

export const validateFuelCalibration: StepValidator<'FUEL_CALIBRATION'> = async (env) => {
  const { ctx, ticket, input, steps } = env;
  const { tankCapacityLitres } = fuelBasicDetails(steps);

  const problem = calibrationProblem(input.points, tankCapacityLitres);
  if (problem) throw fieldError('points', problem);

  const tracker = await requireTrackerIdentifier(ctx.db, ticket);
  await ctx.gateway.setFuelCalibration(tracker, input.points);
  return { data: { points: input.points, tankCapacityLitres } };
};

export const validateFuelVerify: StepValidator<'FUEL_VERIFY'> = async (env) => {
  const { ctx, ticket, input, steps } = env;
  const { tankCapacityLitres } = fuelBasicDetails(steps);
  const health = await requireTrackerHealth(ctx, ticket);
  const litres = health.fuel?.litres ?? null;

  const failures = liveFailures(health, ctx.clock);
  if (litres === null) {
    failures.push('Device is not reporting a calibrated fuel level yet. Wait a minute and reload.');
  } else if (litres < 0 || litres > tankCapacityLitres) {
    failures.push(
      `Reported level ${litres} L is outside the tank capacity of ${tankCapacityLitres} L. Redo the calibration.`,
    );
  } else if (failures.length === 0 && !isFresh(health.fuel?.updatedAt ?? null, ctx.clock)) {
    failures.push(
      'Fuel level reading is more than 5 minutes old. Check the sensor cable, wait for a new reading and reload.',
    );
  }
  return passOrFail(failures, health, ctx.clock, { ...input, litres, tankCapacityLitres });
};
