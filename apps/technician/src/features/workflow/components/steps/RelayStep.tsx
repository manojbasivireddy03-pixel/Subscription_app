import { formatAgo } from '@fsm/contract';
import clsx from 'clsx';
import { Check, KeyRound, ShieldOff, ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Notice } from '@/components/ui/Notice';
import { CheckRow } from '@/components/ui/Toggles';
import { errorMessage, isApiError } from '@/lib/errors';
import { useNow } from '@/lib/hooks';
import { useDeviceHealth, useRelayCommand } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { HealthGate } from '../DeviceReadings';
import { StepLayout, type PrimaryAction } from '../StepLayout';

type Stage = 'immobilise' | 'confirm' | 'finish';

/**
 * Why the API would not send the command. A refusal on the device's state (offline, key
 * still on) comes as sentences to act on; anything else gets the usual plain wording.
 */
function relayRefusals(error: unknown): string[] {
  if (isApiError(error, 'CHECK_FAILED') && error.failures.length > 0) return error.failures;
  return [errorMessage(error, 'Check that the device is online, then try again.')];
}

interface StageRowProps {
  number: number;
  title: string;
  state: 'done' | 'current' | 'upcoming';
  icon: ReactNode;
  children?: ReactNode;
}

function StageRow({ number, title, state, icon, children }: StageRowProps) {
  return (
    <li
      data-testid={`relay-stage-${number}`}
      data-state={state}
      aria-current={state === 'current' ? 'step' : undefined}
      className="flex gap-3"
    >
      <span
        aria-hidden="true"
        className={clsx(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          state === 'done' && 'bg-success text-white',
          state === 'current' && 'bg-brand-600 text-white',
          state === 'upcoming' && 'bg-sunken text-faint',
        )}
      >
        {state === 'done' ? <Check size={18} strokeWidth={3} /> : icon}
      </span>
      <div className="min-w-0 flex-1 pt-1.5">
        <p
          className={clsx('text-body font-bold', state === 'upcoming' ? 'text-muted' : 'text-ink')}
        >
          {title}
          <span className="sr-only">
            {state === 'done' ? ' (done)' : state === 'current' ? ' (do this now)' : ' (later)'}
          </span>
        </p>
        {state === 'current' && children && (
          <div className="mt-2 flex flex-col gap-3">{children}</div>
        )}
      </div>
    </li>
  );
}

/**
 * Relay check in three stages: immobilise, confirm the engine will not start, restore.
 * The stage comes from the relay's reported state, so reloading mid-test picks up where
 * the vehicle actually is. "Test passed" is the API's word on this ticket's own test: it
 * starts out false on every job and again whenever a reviewer reopens the step.
 * The pinned action always performs the current stage.
 */
export function RelayStep(props: StepProps) {
  const { ticket } = props;
  const runner = useStepRunner(props, 'RELAY');
  const health = useDeviceHealth(ticket.id, { live: true });
  const relayCommand = useRelayCommand(ticket.id);
  const now = useNow(10_000);
  const [engineCutConfirmed, setEngineCutConfirmed] = useState(false);
  /** The engine started while immobilised: the test must be run again after a fix. */
  const [failedAttempt, setFailedAttempt] = useState(false);

  const relay = health.data?.relay ?? null;
  const immobilised = relay?.state === 'IMMOBILISED';
  const stage: Stage = immobilised
    ? 'confirm'
    : relay?.testPassed && !failedAttempt
      ? 'finish'
      : 'immobilise';

  const send = (command: 'IMMOBILISE' | 'MOBILISE') => {
    runner.reset();
    relayCommand.mutate(command);
  };

  const startTest = () => {
    setFailedAttempt(false);
    setEngineCutConfirmed(false);
    send('IMMOBILISE');
  };

  const primary: PrimaryAction =
    stage === 'immobilise'
      ? {
          label: 'Immobilise vehicle',
          disabled: !health.data,
          loading: relayCommand.isPending,
          onClick: startTest,
        }
      : stage === 'confirm'
        ? {
            label: 'Restore vehicle',
            disabled: !engineCutConfirmed,
            loading: relayCommand.isPending,
            onClick: () => send('MOBILISE'),
          }
        : {
            label: 'Complete relay check',
            disabled: !engineCutConfirmed,
            loading: runner.isPending,
            onClick: () => runner.run({ engineCutConfirmed: true }),
          };

  const blockedReason =
    stage === 'immobilise' ? 'Waiting for the device' : 'Confirm that the engine did not start';

  const confirmBox = (
    <CheckRow
      checked={engineCutConfirmed}
      onChange={setEngineCutConfirmed}
      testId="relay-engine-cut-confirm"
    >
      I turned the key and the engine did not start
    </CheckRow>
  );

  return (
    <StepLayout {...props} error={runner.error} primary={primary} blockedReason={blockedReason}>
      <HealthGate query={health}>
        {(data) => (
          <Card
            data-testid="relay-state"
            data-relay={data.relay?.state ?? 'UNKNOWN'}
            className="flex items-center gap-3"
          >
            <span
              aria-hidden="true"
              className={clsx(
                'flex size-11 shrink-0 items-center justify-center rounded-full',
                immobilised ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success',
              )}
            >
              {immobilised ? (
                <ShieldOff size={22} strokeWidth={2} />
              ) : (
                <ShieldCheck size={22} strokeWidth={2} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-label text-muted">Relay state</p>
              <p
                className={clsx(
                  'text-base font-bold',
                  immobilised ? 'text-warning' : 'text-success',
                )}
              >
                {data.relay
                  ? immobilised
                    ? 'Immobilised: engine cut'
                    : 'Normal: engine can start'
                  : 'No relay data yet'}
              </p>
              {data.relay?.lastCommandAt && (
                <p className="text-label text-muted">
                  Last command {formatAgo(data.relay.lastCommandAt, now)}
                </p>
              )}
            </div>
          </Card>
        )}
      </HealthGate>

      <Card>
        <ol className="flex flex-col gap-4">
          <StageRow
            number={1}
            title="Immobilise the vehicle"
            state={stage === 'immobilise' ? 'current' : 'done'}
            icon={<ShieldOff size={18} strokeWidth={2} />}
          >
            {failedAttempt && (
              <Notice
                tone="warning"
                title="The relay did not cut the engine"
                testId="relay-failed-attempt"
              >
                <p className="mt-0.5">
                  Check the relay wiring on the ignition line, then run the test again.
                </p>
              </Notice>
            )}
            <p className="text-body text-ink-soft">
              Park the vehicle and turn the key off, then tap Immobilise vehicle. The relay is not
              cut while the ignition is on.
            </p>
          </StageRow>
          <StageRow
            number={2}
            title="Try to start the engine"
            state={stage === 'confirm' ? 'current' : stage === 'finish' ? 'done' : 'upcoming'}
            icon={<KeyRound size={18} strokeWidth={2} />}
          >
            <p className="text-body text-ink-soft">
              Turn the key. With the relay cut in, the engine must not start.
            </p>
            {confirmBox}
            <p className="text-label text-muted">
              If the engine does start, the relay is not cutting the ignition line.
            </p>
            <Button
              variant="secondary"
              data-testid="relay-engine-started"
              disabled={relayCommand.isPending}
              onClick={() => {
                setEngineCutConfirmed(false);
                setFailedAttempt(true);
                send('MOBILISE');
              }}
            >
              The engine started
            </Button>
          </StageRow>
          <StageRow
            number={3}
            title="Restore the vehicle"
            state={stage === 'finish' ? 'current' : 'upcoming'}
            icon={<ShieldCheck size={18} strokeWidth={2} />}
          >
            <p className="text-body text-ink-soft">
              The relay is back to normal and both commands were acknowledged.
            </p>
            {/* Reached by reloading after the restore: the confirmation is still needed. */}
            {!engineCutConfirmed && confirmBox}
            <Button
              variant="ghost"
              data-testid="relay-test-again"
              disabled={relayCommand.isPending}
              onClick={startTest}
            >
              Run the test again
            </Button>
          </StageRow>
        </ol>
      </Card>

      {relayCommand.isError && (
        <Notice
          tone="danger"
          role="alert"
          title="The relay command did not go through"
          testId="relay-error"
        >
          {relayRefusals(relayCommand.error).map((line) => (
            <p key={line} className="mt-0.5">
              {line}
            </p>
          ))}
        </Notice>
      )}
    </StepLayout>
  );
}
