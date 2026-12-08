import {
  formatAgo,
  REPAIR_ACTION_LABEL,
  REPAIR_ISSUE_LABEL,
  RepairAction,
  RepairIssue,
} from '@fsm/contract';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { SelectField, TextAreaField } from '@/components/ui/Field';
import { CheckRow } from '@/components/ui/Toggles';
import { formatCoords, formatNumber } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { capturedValue } from '@/lib/ticket';
import { useDeviceHealth, useReloadTicket } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { DeviceReadings, HealthGate, Reading } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

const ISSUE_OPTIONS = RepairIssue.options.map((value) => ({
  value,
  label: REPAIR_ISSUE_LABEL[value],
}));

function earlierActions(value: unknown): RepairAction[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = RepairAction.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export function RepairCheckStep(props: StepProps) {
  const { ticket, step } = props;
  const runner = useStepRunner(props, 'REPAIR_CHECK');
  const health = useDeviceHealth(ticket.id, { live: true });
  const { reload, reloading } = useReloadTicket(ticket.id);
  const now = useNow(10_000);

  const earlierIssue = RepairIssue.safeParse(capturedValue(step, 'issue'));
  const earlierNotes = capturedValue(step, 'notes');
  const [issue, setIssue] = useState<RepairIssue | ''>(
    earlierIssue.success ? earlierIssue.data : '',
  );
  const [actions, setActions] = useState<RepairAction[]>(() =>
    earlierActions(capturedValue(step, 'actions')),
  );
  const [notes, setNotes] = useState(typeof earlierNotes === 'string' ? earlierNotes : '');

  const toggleAction = (action: RepairAction, on: boolean) =>
    setActions((current) => (on ? [...current, action] : current.filter((a) => a !== action)));

  const ready = issue !== '' && actions.length > 0;

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason="Pick the fault and at least one action taken"
      primary={{
        label: 'Save and continue',
        disabled: !ready,
        loading: runner.isPending,
        onClick: () => {
          if (issue === '') return;
          const trimmed = notes.trim();
          runner.run({ issue, actions, ...(trimmed ? { notes: trimmed } : {}) });
        },
      }}
    >
      {ticket.issueDescription && (
        <Card data-testid="repair-reported-issue">
          <h3 className="text-label font-semibold tracking-wide text-muted uppercase">
            Reported by the customer
          </h3>
          <p className="mt-1 text-body text-ink">{ticket.issueDescription}</p>
        </Card>
      )}

      <HealthGate query={health}>
        {(data) => (
          <>
            <DeviceReadings
              health={data}
              title="GPS data"
              onReload={() => void reload()}
              reloading={reloading}
            >
              <div className="col-span-3 border-t border-line pt-3.5">
                <Reading
                  label="Last location"
                  testId="reading-location"
                  verdict={data.location ? 'plain' : 'bad'}
                  value={
                    data.location
                      ? (data.location.label ?? formatCoords(data.location))
                      : 'No GPS fix'
                  }
                />
              </div>
            </DeviceReadings>

            {ticket.plan === 'FUEL_SENSOR' && (
              <section className="rounded-card bg-card p-4 shadow-card" data-testid="fuel-readings">
                <h3 className="text-label font-semibold tracking-wide text-muted uppercase">
                  Fuel sensor data
                </h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-3">
                  <Reading
                    label="Fuel level"
                    testId="reading-fuel-level"
                    verdict={data.fuel?.litres == null ? 'bad' : 'plain'}
                    value={
                      data.fuel?.litres == null
                        ? 'No Data'
                        : `${formatNumber(data.fuel.litres)}${
                            data.fuel.capacityLitres == null
                              ? ''
                              : ` / ${formatNumber(data.fuel.capacityLitres)}`
                          } L`
                    }
                  />
                  <Reading
                    label="Last updated"
                    testId="reading-fuel-updated"
                    value={formatAgo(data.fuel?.updatedAt, now)}
                  />
                </dl>
              </section>
            )}
          </>
        )}
      </HealthGate>

      <Card className="flex flex-col gap-4">
        <SelectField
          label="What was wrong?"
          data-testid="repair-issue"
          placeholder="Pick the fault you found"
          options={ISSUE_OPTIONS}
          value={issue}
          onChange={(event) => {
            const parsed = RepairIssue.safeParse(event.target.value);
            setIssue(parsed.success ? parsed.data : '');
          }}
        />

        <fieldset>
          <legend className="text-label font-semibold text-ink-soft">
            What did you do? Pick all that apply
          </legend>
          <div className="mt-1 divide-y divide-line">
            {RepairAction.options.map((action) => (
              <CheckRow
                key={action}
                boxed={false}
                checked={actions.includes(action)}
                onChange={(on) => toggleAction(action, on)}
                testId={`repair-action-${action}`}
              >
                {REPAIR_ACTION_LABEL[action]}
              </CheckRow>
            ))}
          </div>
        </fieldset>

        <TextAreaField
          label="Notes (optional)"
          testId="repair-notes"
          value={notes}
          onChange={setNotes}
          maxLength={500}
          placeholder="Anything the IoT team should know"
        />
      </Card>
    </StepLayout>
  );
}
