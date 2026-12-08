import type { StepKey } from '@fsm/contract';
import type { ComponentType } from 'react';
import type { StepProps } from '../../types';
import { CameraCheckStep } from './CameraCheckStep';
import { FuelBasicStep } from './FuelBasicStep';
import { FuelCalibrationStep } from './FuelCalibrationStep';
import { FuelPairingStep } from './FuelPairingStep';
import { FuelVerifyStep } from './FuelVerifyStep';
import { ImeiStep } from './ImeiStep';
import { LocationStep } from './LocationStep';
import { PhotosStep } from './PhotosStep';
import { RelayStep } from './RelayStep';
import { RepairCheckStep } from './RepairCheckStep';
import { TelemetryCheckStep } from './TelemetryCheckStep';
import { VehicleTypeStep } from './VehicleTypeStep';

/** The screen for every step key in the contract. A new key fails to compile until added. */
export const STEP_SCREEN: Record<StepKey, ComponentType<StepProps>> = {
  REPAIR_CHECK: RepairCheckStep,
  VEHICLE_TYPE: VehicleTypeStep,
  IMEI: ImeiStep,
  CONNECTIVITY: (props) => <TelemetryCheckStep {...props} stepKey="CONNECTIVITY" />,
  POWER_1: (props) => <TelemetryCheckStep {...props} stepKey="POWER_1" />,
  POWER_2: (props) => <TelemetryCheckStep {...props} stepKey="POWER_2" />,
  LOCATION: LocationStep,
  RELAY: RelayStep,
  CAMERA_CHECK: CameraCheckStep,
  FUEL_BASIC: FuelBasicStep,
  FUEL_PAIRING: FuelPairingStep,
  FUEL_CALIBRATION: FuelCalibrationStep,
  FUEL_VERIFY: FuelVerifyStep,
  PHOTOS: PhotosStep,
};
