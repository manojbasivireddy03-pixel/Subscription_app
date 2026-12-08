import { z } from 'zod';
import {
  BatteryVoltage,
  type DeviceType,
  type PhotoSlot,
  type Plan,
  RepairAction,
  RepairIssue,
  type StepKey,
  TankShape,
  type TicketType,
  VehicleType,
  type WorkflowKey,
} from './enums';
import { DeviceIdentifier, Imei } from './validation';

/* -------------------------------------------------------------------------- */
/* Business rules shared by server and clients                                */
/* -------------------------------------------------------------------------- */

export const RULES = {
  /** A device packet older than this is treated as "no data". */
  telemetryFreshSeconds: 300,
  /** Device GPS fix must be within this distance of the technician's phone. */
  locationToleranceMetres: 500,
  /** Minimum number of calibration points for a fuel sensor. */
  minCalibrationPoints: 2,
  /** Tank capacity bounds accepted on the fuel "Basic details" step. */
  tankCapacityLitres: { min: 20, max: 1500 },
  /** Largest photo the API accepts, after client-side compression. */
  maxPhotoBytes: 8 * 1024 * 1024,
  /** "Pending since N days" banner appears from this many days. */
  pendingWarnDays: 2,
  /** ...and turns critical from this many days. */
  pendingCriticalDays: 30,
} as const;

/* -------------------------------------------------------------------------- */
/* Workflow and step definitions                                              */
/* -------------------------------------------------------------------------- */

export interface StepDefinition {
  key: StepKey;
  /** Title shown in the step list, e.g. "Connectivity check". */
  title: string;
  /** Short label for the horizontal stepper, e.g. "Network". */
  short: string;
  /** One line telling the technician what to do. */
  hint: string;
}

const STEP: Record<StepKey, StepDefinition> = {
  REPAIR_CHECK: {
    key: 'REPAIR_CHECK',
    title: 'Repair check',
    short: 'Repair',
    hint: 'Inspect the installed device, record the fault and what you did about it.',
  },
  VEHICLE_TYPE: {
    key: 'VEHICLE_TYPE',
    title: 'Select vehicle type',
    short: 'Vehicle',
    hint: 'Pick the vehicle body type and battery voltage.',
  },
  IMEI: {
    key: 'IMEI',
    title: 'Enter IMEI number',
    short: 'IMEI',
    hint: 'Scan or type the IMEI printed on the device you are fitting.',
  },
  CONNECTIVITY: {
    key: 'CONNECTIVITY',
    title: 'Connectivity check',
    short: 'Network',
    hint: 'Power the device and wait until it is online with a verified SIM.',
  },
  POWER_1: {
    key: 'POWER_1',
    title: 'Power check 1',
    short: 'Power 1',
    hint: 'Ignition OFF. The device must report main power connected and ignition off.',
  },
  POWER_2: {
    key: 'POWER_2',
    title: 'Power check 2',
    short: 'Power 2',
    hint: 'Ignition ON. The device must report ignition on.',
  },
  LOCATION: {
    key: 'LOCATION',
    title: 'Location check',
    short: 'Location',
    hint: 'The device GPS fix must match where you are standing.',
  },
  RELAY: {
    key: 'RELAY',
    title: 'Relay check',
    short: 'Relay',
    hint: 'Cut the ignition through the relay, confirm the engine will not start, then restore it.',
  },
  CAMERA_CHECK: {
    key: 'CAMERA_CHECK',
    title: 'Camera check',
    short: 'Camera',
    hint: 'Confirm road and cabin cameras are streaming and the memory card is healthy.',
  },
  FUEL_BASIC: {
    key: 'FUEL_BASIC',
    title: 'Basic details',
    short: 'Basic details',
    hint: 'Enter the sensor serial number and the tank details.',
  },
  FUEL_PAIRING: {
    key: 'FUEL_PAIRING',
    title: 'Pairing',
    short: 'Pairing',
    hint: 'Pair the fuel sensor with the GPS device and wait for a reading.',
  },
  FUEL_CALIBRATION: {
    key: 'FUEL_CALIBRATION',
    title: 'Calibration',
    short: 'Calibration',
    hint: 'Capture the sensor reading at known fuel volumes.',
  },
  FUEL_VERIFY: {
    key: 'FUEL_VERIFY',
    title: 'Verification',
    short: 'Verify',
    hint: 'Confirm the fuel level reported matches the gauge.',
  },
  PHOTOS: {
    key: 'PHOTOS',
    title: 'Installation photos',
    short: 'Photos',
    hint: 'Upload every required photo to complete the process.',
  },
};

export const WORKFLOW_LABEL: Record<WorkflowKey, string> = {
  GPS: 'GPS Installation',
  FUEL_SENSOR: 'Fuel Sensor Installation',
  DASHCAM: 'Dashcam Installation',
  SERVICE: 'Service Steps',
};

/** Suffix used in page headers: "<vehicle> GPS", "<vehicle> Fuel Sensor". */
export const WORKFLOW_SHORT: Record<WorkflowKey, string> = {
  GPS: 'GPS',
  FUEL_SENSOR: 'Fuel Sensor',
  DASHCAM: 'Dashcam',
  SERVICE: 'Service',
};

const GPS_CHECKS: StepKey[] = ['CONNECTIVITY', 'POWER_1', 'POWER_2', 'LOCATION', 'RELAY', 'PHOTOS'];
const DASHCAM_CHECKS: StepKey[] = ['CONNECTIVITY', 'POWER_1', 'POWER_2', 'CAMERA_CHECK', 'PHOTOS'];

/** Which workflows a ticket runs, in order. Later workflows unlock when earlier ones finish. */
export function resolveWorkflows(type: TicketType, plan: Plan): WorkflowKey[] {
  if (type === 'SERVICE') return plan === 'FUEL_SENSOR' ? ['SERVICE', 'FUEL_SENSOR'] : ['SERVICE'];
  if (plan === 'FUEL_SENSOR') return ['GPS', 'FUEL_SENSOR'];
  if (plan === 'DASHCAM') return ['DASHCAM'];
  return ['GPS'];
}

/** Ordered step keys of a workflow. The service workflow depends on the hardware on the plan. */
export function workflowStepKeys(workflow: WorkflowKey, plan: Plan): StepKey[] {
  switch (workflow) {
    case 'GPS':
      return ['VEHICLE_TYPE', 'IMEI', ...GPS_CHECKS];
    case 'DASHCAM':
      return ['VEHICLE_TYPE', 'IMEI', ...DASHCAM_CHECKS];
    case 'SERVICE':
      return ['REPAIR_CHECK', 'IMEI', ...(plan === 'DASHCAM' ? DASHCAM_CHECKS : GPS_CHECKS)];
    case 'FUEL_SENSOR':
      return ['FUEL_BASIC', 'FUEL_PAIRING', 'FUEL_CALIBRATION', 'FUEL_VERIFY', 'PHOTOS'];
  }
}

export function workflowSteps(workflow: WorkflowKey, plan: Plan): StepDefinition[] {
  return workflowStepKeys(workflow, plan).map((key) => STEP[key]);
}

export function stepDefinition(key: StepKey): StepDefinition {
  return STEP[key];
}

/* -------------------------------------------------------------------------- */
/* Hardware rules                                                             */
/* -------------------------------------------------------------------------- */

/** Tracker hardware a plan accepts on the IMEI step. Anything else is a plan mismatch. */
export const PLAN_ALLOWED_TRACKERS: Record<Plan, readonly DeviceType[]> = {
  AIS: ['AIS'],
  NON_AIS: ['NON_AIS'],
  AIS_4G: ['AIS_4G'],
  FUEL_SENSOR: ['AIS', 'NON_AIS', 'AIS_4G'],
  DASHCAM: ['DASHCAM'],
};

/** How a plan reads on screen ("Device type" on the ticket). */
export const PLAN_LABEL: Record<Plan, string> = {
  AIS: 'AIS',
  NON_AIS: 'Non-AIS',
  AIS_4G: 'AIS-4G',
  FUEL_SENSOR: 'GPS + fuel sensor',
  DASHCAM: 'Dashcam',
};

export const DEVICE_TYPE_LABEL: Record<DeviceType, string> = {
  AIS: 'AIS',
  NON_AIS: 'Non-AIS',
  AIS_4G: 'AIS-4G',
  FUEL_SENSOR: 'Fuel sensor',
  DASHCAM: 'Dashcam',
  RELAY: 'Relay',
};

/* -------------------------------------------------------------------------- */
/* Photos                                                                     */
/* -------------------------------------------------------------------------- */

export const PHOTO_SLOT_LABEL: Record<PhotoSlot, string> = {
  DEVICE_IMEI: 'Device IMEI photo',
  POWER_IGNITION: 'Power and ignition connection photo',
  EARTHING: 'Earthing connection photo',
  DEVICE_PLACEMENT: 'Device placement photo',
  REFLECTOR: 'Reflector sticker photo',
  VEHICLE_NUMBER_PLATE: 'Vehicle photo with number plate',
  DASHCAM_MOUNT: 'Dashcam mounting photo',
  DASHCAM_VIEW: 'Dashcam road view photo',
  FUEL_SENSOR_PLACEMENT: 'Fuel sensor placement photo',
  FUEL_TANK: 'Fuel tank photo',
  FUEL_WIRING: 'Sensor wiring and seal photo',
};

/** Photos that must exist before the PHOTOS step of a workflow can be completed. */
export function requiredPhotoSlots(workflow: WorkflowKey, plan: Plan): PhotoSlot[] {
  switch (workflow) {
    case 'FUEL_SENSOR':
      return ['FUEL_SENSOR_PLACEMENT', 'FUEL_TANK', 'FUEL_WIRING'];
    case 'DASHCAM':
      return [
        'DEVICE_IMEI',
        'POWER_IGNITION',
        'DASHCAM_MOUNT',
        'DASHCAM_VIEW',
        'VEHICLE_NUMBER_PLATE',
      ];
    case 'SERVICE':
      return plan === 'DASHCAM'
        ? ['DEVICE_IMEI', 'POWER_IGNITION', 'DASHCAM_MOUNT', 'VEHICLE_NUMBER_PLATE']
        : ['DEVICE_IMEI', 'POWER_IGNITION', 'EARTHING', 'DEVICE_PLACEMENT', 'VEHICLE_NUMBER_PLATE'];
    case 'GPS':
      return [
        'DEVICE_IMEI',
        'POWER_IGNITION',
        'EARTHING',
        'DEVICE_PLACEMENT',
        'REFLECTOR',
        'VEHICLE_NUMBER_PLATE',
      ];
  }
}

/* -------------------------------------------------------------------------- */
/* Step payloads: what the technician sends to complete each step             */
/* -------------------------------------------------------------------------- */

const Empty = z.object({}).strict();

export const LatLng = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof LatLng>;

export const CalibrationPoint = z.object({
  /** Known volume of fuel in the tank when the reading was taken. */
  litres: z.number().min(0),
  /** Raw sensor value reported at that volume. */
  raw: z.number().min(0),
});
export type CalibrationPoint = z.infer<typeof CalibrationPoint>;

/**
 * Request body for `POST /tickets/:id/workflows/:workflow/steps/:step/complete`, per step.
 * Check steps (CONNECTIVITY, POWER_1, POWER_2, ...) carry no input: the server reads
 * live device telemetry and decides pass or fail.
 */
export const STEP_INPUT = {
  REPAIR_CHECK: z.object({
    issue: RepairIssue,
    actions: z
      .array(RepairAction)
      .min(1, 'Select at least one action taken')
      .max(RepairAction.options.length, 'Select each action at most once')
      .refine((actions) => new Set(actions).size === actions.length, {
        message: 'Select each action at most once',
      }),
    notes: z.string().trim().max(500).optional(),
  }),
  VEHICLE_TYPE: z.object({
    vehicleType: VehicleType,
    batteryVoltage: BatteryVoltage,
  }),
  IMEI: z.object({ imei: Imei }),
  CONNECTIVITY: Empty,
  POWER_1: Empty,
  POWER_2: Empty,
  LOCATION: z.object({
    /** Technician's phone position. Omit when the phone has no location permission. */
    phone: LatLng.extend({ accuracyMetres: z.number().min(0).optional() }).optional(),
  }),
  RELAY: z.object({
    /** Technician confirms the engine did not start while immobilised. */
    engineCutConfirmed: z.literal(true),
  }),
  CAMERA_CHECK: z.object({
    /** Technician confirms the camera angle covers the road. */
    angleConfirmed: z.literal(true),
  }),
  FUEL_BASIC: z.object({
    sensorSerial: DeviceIdentifier,
    tankCapacityLitres: z
      .number()
      .min(RULES.tankCapacityLitres.min)
      .max(RULES.tankCapacityLitres.max),
    tankShape: TankShape,
    tankHeightMm: z.number().int().min(100).max(2000),
  }),
  FUEL_PAIRING: Empty,
  FUEL_CALIBRATION: z.object({
    points: z.array(CalibrationPoint).min(RULES.minCalibrationPoints).max(40),
  }),
  FUEL_VERIFY: z.object({
    /** Technician confirms the reported level matches the gauge or dipstick. */
    confirmed: z.literal(true),
  }),
  PHOTOS: Empty,
} as const satisfies Record<StepKey, z.ZodTypeAny>;

export type StepInput<K extends StepKey = StepKey> = z.infer<(typeof STEP_INPUT)[K]>;

export const VEHICLE_TYPE_LABEL: Record<z.infer<typeof VehicleType>, string> = {
  TRUCK: 'Truck',
  TRAILER: 'Trailer',
  TIPPER: 'Tipper',
  TANKER: 'Tanker',
  BUS: 'Bus',
  LCV: 'LCV / pickup',
  CAR: 'Car',
  OTHER: 'Other',
};

export const TANK_SHAPE_LABEL: Record<z.infer<typeof TankShape>, string> = {
  RECTANGULAR: 'Rectangular',
  CYLINDRICAL: 'Cylindrical',
  D_SHAPE: 'D-shape',
};

export const REPAIR_ISSUE_LABEL: Record<z.infer<typeof RepairIssue>, string> = {
  NO_DATA: 'Device not sending data',
  POWER_ISSUE: 'Power supply problem',
  WIRING_DAMAGE: 'Wiring damaged or loose',
  SIM_NETWORK: 'SIM or network problem',
  GPS_ANTENNA: 'GPS antenna / no location',
  DEVICE_DAMAGED: 'Device physically damaged',
  FUEL_SENSOR_ERROR: 'Fuel sensor sending incorrect data',
  CAMERA_FAULT: 'Camera not recording',
  TAMPERED: 'Device tampered with',
  OTHER: 'Other',
};

export const REPAIR_ACTION_LABEL: Record<z.infer<typeof RepairAction>, string> = {
  REWIRED: 'Rewired / fixed connections',
  FUSE_REPLACED: 'Replaced fuse',
  SIM_REPLACED: 'Replaced SIM',
  DEVICE_REPLACED: 'Replaced device',
  FUEL_SENSOR_CLEANED: 'Cleaned fuel sensor',
  FUEL_RECALIBRATED: 'Re-calibrated fuel sensor',
  FUEL_SENSOR_REPLACED: 'Replaced fuel sensor',
  CAMERA_REALIGNED: 'Re-aligned camera',
  NO_FAULT_FOUND: 'No fault found',
};

/** Piecewise-linear interpolation of litres from a raw sensor value. */
export function litresFromRaw(points: CalibrationPoint[], raw: number): number | null {
  const sorted = [...points].sort((a, b) => a.raw - b.raw);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last || sorted.length < 2) return null;
  if (raw <= first.raw) return first.litres;
  if (raw >= last.raw) return last.litres;
  for (let i = 1; i < sorted.length; i += 1) {
    const lo = sorted[i - 1]!;
    const hi = sorted[i]!;
    if (raw <= hi.raw) {
      const t = hi.raw === lo.raw ? 0 : (raw - lo.raw) / (hi.raw - lo.raw);
      return Math.round((lo.litres + t * (hi.litres - lo.litres)) * 10) / 10;
    }
  }
  return last.litres;
}

/** Validate a calibration table: litres and raw strictly increasing, max within tank capacity. */
export function calibrationProblem(
  points: CalibrationPoint[],
  capacityLitres: number,
): string | null {
  if (points.length < RULES.minCalibrationPoints) {
    return `Capture at least ${RULES.minCalibrationPoints} calibration points`;
  }
  const sorted = [...points].sort((a, b) => a.litres - b.litres);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i]!.litres <= sorted[i - 1]!.litres) return 'Each point needs a different volume';
    if (sorted[i]!.raw <= sorted[i - 1]!.raw) {
      return 'Sensor reading must rise as fuel is added. Check the sensor and recapture';
    }
  }
  if (sorted[sorted.length - 1]!.litres > capacityLitres) {
    return `Volume cannot exceed the tank capacity of ${capacityLitres} L`;
  }
  return null;
}
