import clsx from 'clsx';
import { Cctv, CircleCheck, CircleX, HardDrive, Video, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { CheckRow } from '@/components/ui/Toggles';
import { useDeviceHealth } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { HealthGate } from '../DeviceReadings';
import { StepLayout } from '../StepLayout';

interface HealthRowProps {
  icon: LucideIcon;
  label: string;
  ok: boolean;
  okText: string;
  badText: string;
  testId: string;
}

function HealthRow({ icon: Icon, label, ok, okText, badText, testId }: HealthRowProps) {
  return (
    <li className="flex min-h-14 items-center gap-3 py-2" data-testid={testId} data-ok={String(ok)}>
      <Icon size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-muted" />
      <span className="min-w-0 flex-1 text-body font-semibold text-ink">{label}</span>
      <span
        className={clsx(
          'flex shrink-0 items-center gap-1.5 text-body font-bold',
          ok ? 'text-success' : 'text-danger',
        )}
      >
        {ok ? (
          <CircleCheck size={20} strokeWidth={2} aria-hidden="true" />
        ) : (
          <CircleX size={20} strokeWidth={2} aria-hidden="true" />
        )}
        {ok ? okText : badText}
      </span>
    </li>
  );
}

export function CameraCheckStep(props: StepProps) {
  const { ticket } = props;
  const runner = useStepRunner(props, 'CAMERA_CHECK');
  const health = useDeviceHealth(ticket.id, { live: true });
  const [angleConfirmed, setAngleConfirmed] = useState(false);

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason="Confirm the camera angle to run the check"
      primary={{
        label: 'Run check',
        disabled: !angleConfirmed,
        loading: runner.isPending,
        onClick: () => runner.run({ angleConfirmed: true }),
      }}
    >
      <HealthGate query={health}>
        {(data) => (
          <Card data-testid="camera-health">
            <h3 className="text-label font-semibold tracking-wide text-muted uppercase">
              Camera health
            </h3>
            {data.camera ? (
              <ul className="mt-1 divide-y divide-line">
                <HealthRow
                  icon={Video}
                  label="Road camera"
                  ok={data.camera.roadOk}
                  okText="Streaming"
                  badText="No video"
                  testId="camera-road"
                />
                <HealthRow
                  icon={Cctv}
                  label="Cabin camera"
                  ok={data.camera.cabinOk}
                  okText="Streaming"
                  badText="No video"
                  testId="camera-cabin"
                />
                <HealthRow
                  icon={HardDrive}
                  label="Memory card"
                  ok={data.camera.sdCardOk}
                  okText="Healthy"
                  badText="Fault"
                  testId="camera-sd"
                />
              </ul>
            ) : (
              <p className="mt-2 text-body text-ink-soft">
                The dashcam has not reported its cameras yet. Check it is powered, then reload.
              </p>
            )}
          </Card>
        )}
      </HealthGate>

      <CheckRow checked={angleConfirmed} onChange={setAngleConfirmed} testId="camera-angle-confirm">
        The road camera is level and covers the road ahead
      </CheckRow>
    </StepLayout>
  );
}
