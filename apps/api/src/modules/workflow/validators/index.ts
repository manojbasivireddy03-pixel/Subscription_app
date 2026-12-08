import type { StepKey } from '@fsm/contract';
import {
  validateFuelBasic,
  validateFuelCalibration,
  validateFuelPairing,
  validateFuelVerify,
} from './fuel';
import { validateImei } from './imei';
import { validateRepairCheck, validateVehicleType } from './input-only';
import { validatePhotos } from './photos';
import {
  validateCameraCheck,
  validateConnectivity,
  validateLocation,
  validatePower1,
  validatePower2,
  validateRelay,
} from './telemetry';
import type { StepValidator } from './types';

/** One validator per step, as listed in the architecture's validator table. */
export const STEP_VALIDATORS: { [K in StepKey]: StepValidator<K> } = {
  REPAIR_CHECK: validateRepairCheck,
  VEHICLE_TYPE: validateVehicleType,
  IMEI: validateImei,
  CONNECTIVITY: validateConnectivity,
  POWER_1: validatePower1,
  POWER_2: validatePower2,
  LOCATION: validateLocation,
  RELAY: validateRelay,
  CAMERA_CHECK: validateCameraCheck,
  FUEL_BASIC: validateFuelBasic,
  FUEL_PAIRING: validateFuelPairing,
  FUEL_CALIBRATION: validateFuelCalibration,
  FUEL_VERIFY: validateFuelVerify,
  PHOTOS: validatePhotos,
};

export type { StepEnv, StepOutcome, StepValidator } from './types';
