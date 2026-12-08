import { RULES, type DeviceHealth } from '@fsm/contract';
import { useNow } from '@/lib/hooks';
import { useDeviceHealth, useReloadTicket } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { Checklist, type ChecklistItem } from '../Checklist';
import { DeviceReadings, HealthGate } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

type TelemetryStep = 'CONNECTIVITY' | 'POWER_1' | 'POWER_2';

function isFresh(lastPacketAt: string | null, now: Date): boolean {
  if (!lastPacketAt) return false;
  return now.getTime() - new Date(lastPacketAt).getTime() <= RULES.telemetryFreshSeconds * 1000;
}

/** The conditions from the step validators, as a guide. The server makes the call. */
function conditions(
  step: TelemetryStep,
  health: DeviceHealth | undefined,
  now: Date,
): ChecklistItem[] {
  const online: ChecklistItem = { label: 'Device is online', ok: health ? health.online : null };
  const power: ChecklistItem = {
    label: 'Main power is connected',
    ok: health ? health.powerConnected : null,
  };
  switch (step) {
    case 'CONNECTIVITY':
      return [
        online,
        { label: 'SIM is verified', ok: health ? health.simVerified : null },
        {
          label: `Last data received under ${RULES.telemetryFreshSeconds / 60} minutes ago`,
          ok: health ? isFresh(health.lastPacketAt, now) : null,
        },
      ];
    case 'POWER_1':
      return [online, power, { label: 'Ignition is OFF', ok: health ? !health.ignition : null }];
    case 'POWER_2':
      return [online, power, { label: 'Ignition is ON', ok: health ? health.ignition : null }];
  }
}

const WANT_IGNITION: Record<TelemetryStep, boolean | undefined> = {
  CONNECTIVITY: undefined,
  POWER_1: false,
  POWER_2: true,
};

/**
 * Connectivity, power check 1 and power check 2. The phone sends nothing: the server
 * reads the device and either passes the step or says what is still wrong.
 */
export function TelemetryCheckStep(props: StepProps & { stepKey: TelemetryStep }) {
  const { ticket, stepKey } = props;
  const runner = useStepRunner(props, stepKey);
  const health = useDeviceHealth(ticket.id, { live: true });
  const { reload, reloading } = useReloadTicket(ticket.id);
  const now = useNow(5000);

  return (
    <StepLayout
      {...props}
      error={runner.error}
      primary={{
        label: 'Run check',
        loading: runner.isPending,
        onClick: () => runner.run({}),
      }}
    >
      <HealthGate query={health}>
        {(data) => (
          <DeviceReadings
            health={data}
            wantIgnition={WANT_IGNITION[stepKey]}
            onReload={() => void reload()}
            reloading={reloading}
          />
        )}
      </HealthGate>
      <Checklist items={conditions(stepKey, health.data, now)} />
    </StepLayout>
  );
}
