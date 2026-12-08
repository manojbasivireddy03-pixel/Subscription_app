import { RULES, STEP_INPUT, TANK_SHAPE_LABEL, TankShape } from '@fsm/contract';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { ChoiceGrid } from '@/components/ui/Toggles';
import { capturedValue } from '@/lib/ticket';
import { deviceProblem } from '../../deviceProblem';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { IdentifierField } from '../IdentifierField';
import { InventoryPicker } from '../InventoryPicker';
import { StepLayout } from '../StepLayout';

const SHAPE_OPTIONS = TankShape.options.map((value) => ({ value, label: TANK_SHAPE_LABEL[value] }));
const { min: MIN_CAPACITY, max: MAX_CAPACITY } = RULES.tankCapacityLitres;
const SERIAL_RE = /^[A-Z0-9-]{6,24}$/;

/** Our wording for each field the contract's schema can reject. */
const FIELD_COPY = {
  sensorSerial: 'Enter the serial printed on the sensor: 6 to 24 letters, digits or dashes.',
  tankCapacityLitres: `Enter a capacity between ${MIN_CAPACITY} and ${MAX_CAPACITY} litres.`,
  tankHeightMm: 'Enter the tank height in whole millimetres, between 100 and 2000.',
  tankShape: 'Pick the tank shape.',
} as const;
type FieldName = keyof typeof FIELD_COPY;

function serialFromScan(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  return SERIAL_RE.test(value) ? value : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

export function FuelBasicStep(props: StepProps) {
  const { ticket, step } = props;
  const runner = useStepRunner(props, 'FUEL_BASIC');
  const earlierShape = TankShape.safeParse(capturedValue(step, 'tankShape'));

  const [serial, setSerial] = useState(asText(capturedValue(step, 'sensorSerial')));
  const [capacity, setCapacity] = useState(asText(capturedValue(step, 'tankCapacityLitres')));
  const [height, setHeight] = useState(asText(capturedValue(step, 'tankHeightMm')));
  const [shape, setShape] = useState<TankShape | null>(
    earlierShape.success ? earlierShape.data : null,
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});

  const problem = deviceProblem(runner.error, { plan: ticket.plan, kind: 'fuelSensor' });
  const filled = serial !== '' && capacity !== '' && height !== '' && shape !== null;

  const clear = (field: FieldName) => {
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
    if (runner.error) runner.reset();
  };

  const submit = () => {
    const parsed = STEP_INPUT.FUEL_BASIC.safeParse({
      sensorSerial: serial,
      tankCapacityLitres: capacity === '' ? Number.NaN : Number(capacity),
      tankShape: shape,
      tankHeightMm: height === '' ? Number.NaN : Number(height),
    });
    if (!parsed.success) {
      const errors: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === 'string' && field in FIELD_COPY) {
          errors[field as FieldName] = FIELD_COPY[field as FieldName];
        }
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    runner.run(parsed.data);
  };

  return (
    <StepLayout
      {...props}
      error={problem ? null : runner.error}
      blockedReason="Fill in the sensor serial and all three tank details"
      primary={{
        label: 'Save and continue',
        disabled: !filled,
        loading: runner.isPending,
        onClick: submit,
      }}
    >
      <Card className="flex flex-col gap-4">
        <IdentifierField
          label="Fuel sensor serial number"
          kind="serial"
          testId="fuel-serial"
          value={serial}
          onChange={(value) => {
            setSerial(value);
            clear('sensorSerial');
          }}
          hint="Printed on the sensor head"
          error={fieldErrors.sensorSerial}
          acceptScan={serialFromScan}
          scanTitle="Scan the sensor label"
        />
        {problem && (
          <Notice tone="danger" role="alert" title={problem.title} testId="device-problem">
            <p className="mt-0.5">{problem.body}</p>
          </Notice>
        )}
        <InventoryPicker
          types={['FUEL_SENSOR']}
          selected={serial}
          onPick={(value) => {
            setSerial(value);
            clear('sensorSerial');
          }}
          ticketId={ticket.id}
          testIdPrefix="fuel-serial"
        />
      </Card>

      <Card className="flex flex-col gap-4">
        <h3 className="text-body font-bold text-ink">Tank details</h3>
        <TextField
          label="Tank capacity"
          data-testid="fuel-capacity"
          type="number"
          inputMode="decimal"
          min={MIN_CAPACITY}
          max={MAX_CAPACITY}
          value={capacity}
          trailing={<span className="text-body font-semibold">L</span>}
          hint={`${MIN_CAPACITY} to ${MAX_CAPACITY} litres`}
          error={fieldErrors.tankCapacityLitres}
          className="id-text text-lg font-semibold"
          onChange={(event) => {
            setCapacity(event.target.value);
            clear('tankCapacityLitres');
          }}
        />
        <div className="flex flex-col gap-1.5">
          <p className="text-label font-semibold text-ink-soft">Tank shape</p>
          <ChoiceGrid
            label="Tank shape"
            options={SHAPE_OPTIONS}
            value={shape}
            onChange={(value) => {
              setShape(value);
              clear('tankShape');
            }}
            columns={3}
            testIdPrefix="fuel-shape"
          />
          {fieldErrors.tankShape && (
            <p role="alert" className="text-label font-medium text-danger">
              {fieldErrors.tankShape}
            </p>
          )}
        </div>
        <TextField
          label="Tank height"
          data-testid="fuel-height"
          type="number"
          inputMode="numeric"
          min={100}
          max={2000}
          step={1}
          value={height}
          trailing={<span className="text-body font-semibold">mm</span>}
          hint="100 to 2000 mm, measured inside the tank"
          error={fieldErrors.tankHeightMm}
          className="id-text text-lg font-semibold"
          onChange={(event) => {
            setHeight(event.target.value);
            clear('tankHeightMm');
          }}
        />
      </Card>
    </StepLayout>
  );
}
