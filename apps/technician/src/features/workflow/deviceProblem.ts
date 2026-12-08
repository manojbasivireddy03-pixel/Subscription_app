import { DEVICE_TYPE_LABEL, PLAN_ALLOWED_TRACKERS, PLAN_LABEL, type Plan } from '@fsm/contract';
import { isApiError } from '@/lib/errors';

export interface DeviceProblem {
  title: string;
  body: string;
}

function listOf(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

/**
 * Turns the API's refusal to bind a device into what happened and what to do next.
 * Returns null for any other error, which the step shows the usual way.
 */
export function deviceProblem(
  error: unknown,
  context: { plan: Plan; kind: 'tracker' | 'fuelSensor' },
): DeviceProblem | null {
  const noun = context.kind === 'tracker' ? 'IMEI' : 'serial number';

  if (isApiError(error, 'DEVICE_PLAN_MISMATCH')) {
    if (context.kind === 'fuelSensor') {
      return {
        title: 'This is not a fuel sensor',
        body: 'The serial number belongs to a different kind of device. Enter the serial printed on the fuel sensor.',
      };
    }
    const allowed = listOf(PLAN_ALLOWED_TRACKERS[context.plan].map((t) => DEVICE_TYPE_LABEL[t]));
    return {
      title: 'Device type does not match the plan',
      body: `This ticket's plan is ${PLAN_LABEL[context.plan]}. It accepts ${allowed} devices only. Fit a matching device and enter its IMEI.`,
    };
  }
  if (isApiError(error, 'DEVICE_NOT_IN_INVENTORY')) {
    return {
      title: 'This device is not in your inventory',
      body: 'Add it from the Inventory tab first, or pick one of the devices you already hold.',
    };
  }
  if (isApiError(error, 'DEVICE_NOT_FOUND')) {
    return {
      title: `We do not know this ${noun}`,
      body: `Check it against the label on the device. If it is right, call support so the device can be added to stock.`,
    };
  }
  if (isApiError(error, 'DEVICE_UNAVAILABLE')) {
    return {
      title: 'This device is already in use',
      body: 'It is linked to another job or vehicle. Use a different device.',
    };
  }
  return null;
}
