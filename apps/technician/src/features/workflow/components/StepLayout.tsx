import { PHOTO_SLOT_LABEL, PhotoSlot, stepDefinition } from '@fsm/contract';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { ActionBar } from '@/components/ui/Screen';
import { SimulatorChip } from '@/features/simulator/components/SimulatorChip';
import { errorMessage, isApiError } from '@/lib/errors';
import { orderedSteps } from '@/lib/ticket';
import type { StepProps } from '../types';

/** Photo slots named in a PHOTOS_MISSING refusal, in the technician's words. */
function missingPhotoLabels(error: unknown): string[] {
  if (!isApiError(error, 'PHOTOS_MISSING')) return [];
  const missing = (error.details as { missing?: unknown } | undefined)?.missing;
  if (!Array.isArray(missing)) return [];
  return missing.flatMap((slot) => {
    const parsed = PhotoSlot.safeParse(slot);
    return parsed.success ? [PHOTO_SLOT_LABEL[parsed.data]] : [];
  });
}

/**
 * Why the API refused the step, in plain words. A failed check lists each unmet
 * condition exactly as the server phrased it; nothing here ever prints a code.
 */
export function StepError({ error }: { error: unknown }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [error]);

  const isCheck = isApiError(error, 'CHECK_FAILED');
  const lines = isCheck ? error.failures : missingPhotoLabels(error);

  return (
    <div ref={ref} className="scroll-mb-36">
      <Notice
        tone="danger"
        role="alert"
        testId={isCheck ? 'step-failures' : 'step-error'}
        title={isCheck ? 'Not passed yet' : 'That did not go through'}
      >
        {lines.length > 0 ? (
          <>
            {!isCheck && <p className="mt-0.5">These photos are still missing:</p>}
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {isCheck && (
              <p className="mt-2 text-label text-ink-soft">Fix these, then run the check again.</p>
            )}
          </>
        ) : (
          <p className="mt-0.5">
            {errorMessage(
              error,
              isCheck
                ? 'The device did not meet the conditions for this step. Reload and try again.'
                : undefined,
            )}
          </p>
        )}
      </Notice>
    </div>
  );
}

export interface PrimaryAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
}

interface StepLayoutProps extends StepProps {
  children: ReactNode;
  /** The one action pinned to the bottom of the screen. */
  primary: PrimaryAction;
  /** One line above a disabled primary action saying what is still needed. */
  blockedReason?: string | null;
  /** A refusal from the API to show under the content. */
  error?: unknown;
  /** Overrides the step's standard hint (e.g. on a service ticket). */
  hint?: string;
}

/** Body of every step screen: where you are, what to do, the content, the pinned action. */
export function StepLayout({
  ticket,
  workflow,
  step,
  children,
  primary,
  blockedReason,
  error,
  hint,
}: StepLayoutProps) {
  const definition = stepDefinition(step.key);
  const steps = orderedSteps(workflow);
  const number = steps.findIndex((s) => s.key === step.key) + 1;

  return (
    <>
      <main
        className="flex flex-1 flex-col gap-4 px-4 pt-4 pb-20"
        data-testid={`step-screen-${step.key}`}
      >
        <div>
          <p className="text-label font-semibold text-muted">
            Step {number} of {steps.length}
          </p>
          <h2 className="text-xl font-bold text-ink" data-testid="step-title">
            {definition.title}
          </h2>
          <p className="mt-1 text-body text-ink-soft" data-testid="step-hint">
            {hint ?? definition.hint}
          </p>
        </div>
        {children}
        {error ? <StepError error={error} /> : null}
      </main>
      <ActionBar>
        <SimulatorChip ticket={ticket} />
        {blockedReason && primary.disabled && (
          <p className="mb-2 text-center text-label text-muted" data-testid="step-blocked-reason">
            {blockedReason}
          </p>
        )}
        <Button
          size="lg"
          fullWidth
          data-testid="step-primary"
          onClick={primary.onClick}
          disabled={primary.disabled}
          loading={primary.loading}
          icon={primary.icon}
        >
          {primary.label}
        </Button>
      </ActionBar>
    </>
  );
}
