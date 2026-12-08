import { BatteryVoltage, VEHICLE_TYPE_LABEL, VehicleType } from '@fsm/contract';
import {
  Bus,
  Car,
  Caravan,
  Droplet,
  Ellipsis,
  Shovel,
  Truck,
  Van,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { ChoiceGrid } from '@/components/ui/Toggles';
import { capturedValue } from '@/lib/ticket';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { StepLayout } from '../StepLayout';

const VEHICLE_ICON: Record<VehicleType, LucideIcon> = {
  TRUCK: Truck,
  TRAILER: Caravan,
  TIPPER: Shovel,
  TANKER: Droplet,
  BUS: Bus,
  LCV: Van,
  CAR: Car,
  OTHER: Ellipsis,
};

const VEHICLE_OPTIONS = VehicleType.options.map((value) => {
  const Icon = VEHICLE_ICON[value];
  return {
    value,
    label: VEHICLE_TYPE_LABEL[value],
    icon: <Icon size={24} strokeWidth={2} />,
  };
});

const VOLTAGE_OPTIONS = BatteryVoltage.options.map((value) => ({
  value,
  label: value.replace('V', ' V'),
}));

export function VehicleTypeStep(props: StepProps) {
  const runner = useStepRunner(props, 'VEHICLE_TYPE');
  // On rework the earlier answer is offered back rather than asked again from scratch.
  const earlierType = VehicleType.safeParse(capturedValue(props.step, 'vehicleType'));
  const earlierVoltage = BatteryVoltage.safeParse(capturedValue(props.step, 'batteryVoltage'));
  const [vehicleType, setVehicleType] = useState<VehicleType | null>(
    earlierType.success ? earlierType.data : null,
  );
  const [batteryVoltage, setBatteryVoltage] = useState<BatteryVoltage | null>(
    earlierVoltage.success ? earlierVoltage.data : null,
  );

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason="Pick the vehicle type and the battery voltage"
      primary={{
        label: 'Save and continue',
        disabled: !vehicleType || !batteryVoltage,
        loading: runner.isPending,
        onClick: () => {
          if (vehicleType && batteryVoltage) runner.run({ vehicleType, batteryVoltage });
        },
      }}
    >
      <Card className="flex flex-col gap-3">
        <h3 className="text-body font-bold text-ink">Vehicle type</h3>
        <ChoiceGrid
          label="Vehicle type"
          options={VEHICLE_OPTIONS}
          value={vehicleType}
          onChange={setVehicleType}
          columns={4}
          testIdPrefix="vehicle-type"
        />
      </Card>
      <Card className="flex flex-col gap-3">
        <h3 className="text-body font-bold text-ink">Battery voltage</h3>
        <ChoiceGrid
          label="Battery voltage"
          options={VOLTAGE_OPTIONS}
          value={batteryVoltage}
          onChange={setBatteryVoltage}
          columns={2}
          testIdPrefix="battery-voltage"
        />
      </Card>
    </StepLayout>
  );
}
