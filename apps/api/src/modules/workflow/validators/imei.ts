import { DEVICE_TYPE_LABEL, PLAN_ALLOWED_TRACKERS, type RepairAction } from '@fsm/contract';
import { AppError, fieldError } from '../../../core/errors';
import type { DeviceRow, TicketStepRow } from '../../../db/schema';
import {
  assertNotBoundElsewhere,
  bindDevice,
  findDeviceByIdentifier,
  isHeldBy,
  isInstalledOnVehicle,
} from '../devices';
import type { StepValidator } from './types';

function replacementRecorded(steps: TicketStepRow[]): boolean {
  const repair = steps.find((s) => s.stepKey === 'REPAIR_CHECK');
  const actions = repair?.data?.actions;
  const replaced: RepairAction = 'DEVICE_REPLACED';
  return Array.isArray(actions) && actions.includes(replaced);
}

function planMismatch(plan: keyof typeof PLAN_ALLOWED_TRACKERS, actual: string): AppError {
  const accepted = PLAN_ALLOWED_TRACKERS[plan].map((type) => DEVICE_TYPE_LABEL[type]).join(' or ');
  return new AppError(
    'DEVICE_PLAN_MISMATCH',
    `Device type is not matching with the plan. This is a ${actual} device; this ticket needs ${accepted}.`,
  );
}

export const validateImei: StepValidator<'IMEI'> = async (env) => {
  const { ctx, actor, ticket, workflow, input, steps } = env;

  const device = await findDeviceByIdentifier(ctx.db, input.imei);
  if (!device) {
    throw new AppError(
      'DEVICE_NOT_FOUND',
      `IMEI ${input.imei} is not in inventory. Check the number, or ask the admin to add the device.`,
    );
  }

  // The ticket naming a device is not enough: inventory must have it installed on this vehicle.
  const isAlreadyOnVehicle = (current: DeviceRow): boolean =>
    ticket.existingDeviceIdentifier === current.identifier && isInstalledOnVehicle(current, ticket);
  const assertMayFit = (current: DeviceRow): void => {
    if (isAlreadyOnVehicle(current) || isHeldBy(current, actor)) return;
    throw new AppError(
      'DEVICE_NOT_IN_INVENTORY',
      'This device is not in your inventory. Add it from the Inventory tab, then try again.',
    );
  };

  if (isAlreadyOnVehicle(device) && replacementRecorded(steps)) {
    throw fieldError(
      'imei',
      'You recorded that the device was replaced. Enter the IMEI of the new device, not the one you removed.',
    );
  }
  assertMayFit(device);
  if (!PLAN_ALLOWED_TRACKERS[ticket.plan].includes(device.type)) {
    throw planMismatch(ticket.plan, DEVICE_TYPE_LABEL[device.type]);
  }
  await assertNotBoundElsewhere(ctx.db, device, ticket.id);

  return {
    data: { imei: device.identifier, deviceType: device.type, simNumber: device.simNumber },
    commit: (tx) =>
      bindDevice(tx, { ticketId: ticket.id, workflow, deviceId: device.id, assertMayFit }),
  };
};
