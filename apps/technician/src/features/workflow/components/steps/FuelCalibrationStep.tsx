import {
  CalibrationPoint,
  calibrationProblem,
  formatAgo,
  litresFromRaw,
  RULES,
} from '@fsm/contract';
import { Gauge, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { formatNumber, plural } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { capturedValue, findStep } from '@/lib/ticket';
import { useDeviceHealth } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { HealthGate } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

const Points = z.array(CalibrationPoint);
const draftKey = (ticketId: number) => `fsm.technician.calibration.${ticketId}`;

/**
 * Points captured so far. Calibration means filling a tank in stages, so the draft
 * survives a reload or the phone sleeping; on rework it starts from what was sent before.
 */
function initialPoints(ticketId: number, earlier: unknown): CalibrationPoint[] {
  try {
    const stored = Points.safeParse(
      JSON.parse(sessionStorage.getItem(draftKey(ticketId)) ?? 'null'),
    );
    if (stored.success && stored.data.length > 0) return stored.data;
  } catch {
    /* unreadable draft: start clean */
  }
  const sent = Points.safeParse(earlier);
  return sent.success ? sent.data : [];
}

export function FuelCalibrationStep(props: StepProps) {
  const { ticket, step } = props;
  const runner = useStepRunner(props, 'FUEL_CALIBRATION');
  const health = useDeviceHealth(ticket.id, { live: true });
  const now = useNow(10_000);

  const [points, setPoints] = useState<CalibrationPoint[]>(() =>
    initialPoints(ticket.id, capturedValue(step, 'points')),
  );
  const [litresInput, setLitresInput] = useState('');
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [tableProblem, setTableProblem] = useState<string | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey(ticket.id), JSON.stringify(points));
    } catch {
      /* storage full or blocked: the draft simply will not survive a reload */
    }
  }, [points, ticket.id]);

  const basicCapacity = capturedValue(
    findStep(ticket, 'FUEL_SENSOR', 'FUEL_BASIC'),
    'tankCapacityLitres',
  );
  const capacity =
    health.data?.fuel?.capacityLitres ?? (typeof basicCapacity === 'number' ? basicCapacity : null);
  const liveRaw = health.data?.fuel?.raw ?? null;
  const sorted = [...points].sort((a, b) => a.litres - b.litres);
  const enough = points.length >= RULES.minCalibrationPoints;
  const estimate = enough && liveRaw !== null ? litresFromRaw(points, liveRaw) : null;

  const capture = async () => {
    setCaptureError(null);
    setTableProblem(null);
    runner.reset();
    const litres = Number(litresInput);
    if (litresInput.trim() === '' || !Number.isFinite(litres) || litres < 0) {
      setCaptureError('Enter how many litres are in the tank right now.');
      return;
    }
    if (capacity !== null && litres > capacity) {
      setCaptureError(`Volume cannot exceed the tank capacity of ${formatNumber(capacity)} L.`);
      return;
    }
    if (points.some((p) => p.litres === litres)) {
      setCaptureError(
        `There is already a point at ${formatNumber(litres)} L. Delete it first to capture it again.`,
      );
      return;
    }
    setCapturing(true);
    // Read the device now rather than trusting a reading that may be a few seconds old.
    const fresh = await health.refetch();
    setCapturing(false);
    const raw = fresh.data?.fuel?.raw ?? null;
    if (raw === null) {
      setCaptureError(
        'No sensor reading yet. Check the sensor is paired and powered, then try again.',
      );
      return;
    }
    setPoints((current) => [...current, { litres, raw }]);
    setLitresInput('');
  };

  const submit = () => {
    const problem = calibrationProblem(points, capacity ?? Number.POSITIVE_INFINITY);
    setTableProblem(problem);
    if (problem) return;
    runner.run({ points: sorted }, { onSaved: () => clearCalibrationDraft(ticket.id) });
  };

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason={`Capture at least ${RULES.minCalibrationPoints} points to save`}
      primary={{
        label: 'Save calibration',
        disabled: !enough,
        loading: runner.isPending,
        onClick: submit,
      }}
    >
      <HealthGate query={health}>
        {(data) => (
          <Card className="flex items-center gap-3" data-testid="calibration-live">
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600"
            >
              <Gauge size={22} strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-label text-muted">Live sensor reading</p>
              <p
                className="id-text text-2xl font-extrabold text-ink"
                data-testid="calibration-live-raw"
              >
                {data.fuel?.raw == null ? 'No Data' : formatNumber(data.fuel.raw)}
              </p>
              <p className="text-label text-muted">
                Updated {formatAgo(data.fuel?.updatedAt, now)}
                {capacity !== null && ` · tank holds ${formatNumber(capacity)} L`}
              </p>
            </div>
          </Card>
        )}
      </HealthGate>

      <Card className="flex flex-col gap-3">
        <h3 className="text-body font-bold text-ink">Add point</h3>
        <p className="text-label text-muted">
          Fill the tank to a known volume, wait for the reading to settle, then capture it. Start
          with the lowest level.
        </p>
        <TextField
          label="Fuel in the tank now"
          data-testid="calibration-litres"
          type="number"
          inputMode="decimal"
          min={0}
          value={litresInput}
          trailing={<span className="text-body font-semibold">L</span>}
          error={captureError}
          className="id-text text-lg font-semibold"
          onChange={(event) => {
            setLitresInput(event.target.value);
            setCaptureError(null);
          }}
        />
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          data-testid="calibration-capture"
          loading={capturing}
          onClick={() => void capture()}
        >
          Capture reading
        </Button>
      </Card>

      <Card className="p-0" data-testid="calibration-table">
        <div className="flex items-baseline justify-between gap-3 px-4 pt-4">
          <h3 className="text-body font-bold text-ink">Captured points</h3>
          <p className="text-label text-muted" data-testid="calibration-count">
            {plural(points.length, 'point')}
          </p>
        </div>
        {sorted.length === 0 ? (
          <p className="px-4 pt-2 pb-4 text-body text-ink-soft">
            No points yet. You need at least {RULES.minCalibrationPoints}.
          </p>
        ) : (
          <table className="mt-2 w-full text-left">
            <thead>
              <tr className="border-b border-line text-label text-muted">
                <th scope="col" className="py-2 pl-4 font-semibold">
                  Volume
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Sensor reading
                </th>
                <th scope="col" className="w-14 py-2 pr-2">
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sorted.map((point) => (
                <tr key={point.litres} data-testid="calibration-row">
                  <td className="id-text py-1 pl-4 text-body font-bold text-ink">
                    {formatNumber(point.litres)} L
                  </td>
                  <td className="id-text py-1 text-body font-semibold text-ink-soft">
                    {formatNumber(point.raw)}
                  </td>
                  <td className="py-1 pr-1 text-right">
                    <button
                      type="button"
                      aria-label={`Delete the point at ${formatNumber(point.litres)} litres`}
                      data-testid={`calibration-delete-${point.litres}`}
                      onClick={() => {
                        setPoints((current) => current.filter((p) => p.litres !== point.litres));
                        setTableProblem(null);
                      }}
                      className="inline-flex size-12 items-center justify-center rounded-full text-danger active:bg-danger-soft"
                    >
                      <Trash2 size={20} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {estimate !== null && (
          <p
            className="border-t border-line px-4 py-3 text-label text-muted"
            data-testid="calibration-estimate"
          >
            With these points the tank reads about{' '}
            <span className="id-text font-bold text-ink">{formatNumber(estimate)} L</span> right
            now.
          </p>
        )}
      </Card>

      {tableProblem && (
        <Notice
          tone="danger"
          role="alert"
          title="Fix the calibration table"
          testId="calibration-problem"
        >
          <p className="mt-0.5">{tableProblem}.</p>
        </Notice>
      )}
    </StepLayout>
  );
}

/** Forget the draft once the step is saved. */
function clearCalibrationDraft(ticketId: number): void {
  try {
    sessionStorage.removeItem(draftKey(ticketId));
  } catch {
    /* nothing to clear */
  }
}
