import type { CalibrationPoint, DeviceHealth, RelayCommand, SimulatorPatch } from '@fsm/contract';

/**
 * Everything the API needs from the telematics platform the devices report to.
 * Swapping the simulator for a vendor platform means implementing this interface.
 *
 * Implementations may be slow or remote, so callers never hold a database transaction
 * open across a gateway call.
 */
export interface DeviceGateway {
  /** Live snapshot of a tracker or dashcam. Null when the platform does not know the device. */
  getHealth(identifier: string): Promise<DeviceHealth | null>;
  sendRelayCommand(identifier: string, command: RelayCommand): Promise<DeviceHealth>;
  pairFuelSensor(
    identifier: string,
    sensorSerial: string,
    capacityLitres: number,
  ): Promise<DeviceHealth>;
  setFuelCalibration(identifier: string, points: CalibrationPoint[]): Promise<void>;
}

/** Demo controls. Only the simulator has them. */
export interface SimulatorControls {
  patch(identifier: string, patch: SimulatorPatch): Promise<DeviceHealth | null>;
}
