import { PHOTO_SLOT_LABEL, requiredPhotoSlots, stepDefinition } from '@fsm/contract';
import { ArrowRight, ImageOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClasses } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { ActionBar } from '@/components/ui/Screen';
import { formatDateTime } from '@/lib/format';
import { paths } from '@/lib/paths';
import { isEditable, nextAvailableStep, orderedSteps } from '@/lib/ticket';
import { photoSrc } from '../queries';
import type { StepProps } from '../types';
import { CapturedData } from './CapturedData';

function CapturedPhotos({ ticket, workflow }: StepProps) {
  const slots = requiredPhotoSlots(workflow.key, ticket.plan);
  return (
    <ul className="grid grid-cols-2 gap-3" data-testid="captured-photos">
      {slots.map((slot) => {
        const photo = ticket.photos.find((p) => p.workflow === workflow.key && p.slot === slot);
        return (
          <li key={slot} className="overflow-hidden rounded-card bg-card shadow-card">
            {photo ? (
              <img
                src={photoSrc(photo)}
                alt={PHOTO_SLOT_LABEL[slot]}
                loading="lazy"
                className="aspect-[4/3] w-full bg-sunken object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 bg-sunken text-label text-muted">
                <ImageOff size={22} strokeWidth={2} aria-hidden="true" />
                No photo
              </div>
            )}
            <p className="px-3 py-2 text-label font-semibold text-ink-soft">
              {PHOTO_SLOT_LABEL[slot]}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** A step that can no longer be edited: what was captured, and one way onward. */
export function CompletedStep(props: StepProps) {
  const { ticket, workflow, step } = props;
  const definition = stepDefinition(step.key);
  const steps = orderedSteps(workflow);
  const number = steps.findIndex((s) => s.key === step.key) + 1;
  const next = isEditable(ticket.status) ? nextAvailableStep(ticket) : null;

  return (
    <>
      <main
        className="flex flex-1 flex-col gap-4 px-4 pt-4 pb-8"
        data-testid={`step-screen-${step.key}`}
        data-readonly="true"
      >
        <div>
          <p className="text-label font-semibold text-muted">
            Step {number} of {steps.length}
          </p>
          <h2 className="text-xl font-bold text-ink" data-testid="step-title">
            {definition.title}
          </h2>
        </div>
        {step.status === 'COMPLETED' ? (
          <>
            <Notice tone="success" title="Step completed" testId="step-completed">
              <p className="mt-0.5">
                {step.completedAt ? `Saved on ${formatDateTime(step.completedAt)}. ` : ''}
                This is what was captured. It cannot be changed here.
              </p>
            </Notice>
            {step.key === 'PHOTOS' ? <CapturedPhotos {...props} /> : <CapturedData step={step} />}
          </>
        ) : (
          <Notice tone="neutral" title="This step was not done" testId="step-not-done">
            <p className="mt-0.5">
              The ticket can no longer be changed, so there is nothing to do here.
            </p>
          </Notice>
        )}
      </main>
      <ActionBar>
        <Link
          to={next ? paths.step(ticket.id, next.workflow, next.step) : paths.ticket(ticket.id)}
          replace
          data-testid="step-primary"
          className={buttonClasses({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          <span className="min-w-0 truncate">
            {next ? `Continue: ${stepDefinition(next.step).title}` : 'Back to ticket'}
          </span>
          {next && <ArrowRight size={20} strokeWidth={2} aria-hidden="true" className="shrink-0" />}
        </Link>
      </ActionBar>
    </>
  );
}
