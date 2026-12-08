import {
  ApiError,
  PHOTO_SLOT_LABEL,
  requiredPhotoSlots,
  type Photo,
  type PhotoSlot,
} from '@fsm/contract';
import clsx from 'clsx';
import { Camera, Check, ChevronDown, RotateCcw, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { isLastWorkflow } from '@/lib/ticket';
import { photoSrc, useDeletePhoto, useUploadPhoto } from '../../queries';
import type { StepProps } from '../../types';
import { useStepRunner } from '../../useStepRunner';
import { StepLayout } from '../StepLayout';

type Phase = 'idle' | 'preparing' | 'uploading';

interface PhotoSlotRowProps extends StepProps {
  slot: PhotoSlot;
  photo: Photo | undefined;
  expanded: boolean;
  onToggle: () => void;
  onUploaded: () => void;
}

/** One required photo: a row that expands to the picture and its capture controls. */
function PhotoSlotRow({
  ticket,
  workflow,
  slot,
  photo,
  expanded,
  onToggle,
  onUploaded,
}: PhotoSlotRowProps) {
  const upload = useUploadPhoto(ticket.id);
  const remove = useDeletePhoto(ticket.id);
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  /** The shrunk photo straight from this phone, shown while (and after) it uploads. */
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  const busy = phase !== 'idle' || remove.isPending;
  const filled = photo !== undefined;
  const label = PHOTO_SLOT_LABEL[slot];
  const preview = localPreview ?? (photo ? photoSrc(photo) : null);
  const panelId = `photo-panel-${slot}`;

  const onFile = async (file: File) => {
    setProblem(null);
    setPhase('preparing');
    try {
      await upload.mutateAsync({
        workflow: workflow.key,
        slot,
        file,
        onUploading: (compressed) => {
          setLocalPreview(URL.createObjectURL(compressed));
          setPhase('uploading');
        },
      });
      onUploaded();
    } catch (error) {
      setLocalPreview(null);
      setProblem(
        error instanceof ApiError
          ? errorMessage(error, 'The photo did not upload. Try again.')
          : error instanceof Error && error.message
            ? error.message
            : 'The photo did not upload. Try again.',
      );
    } finally {
      setPhase('idle');
    }
  };

  const onRemove = () => {
    if (!photo) return;
    setProblem(null);
    remove.mutate(photo.id, {
      onSuccess: () => setLocalPreview(null),
      onError: (error) => setProblem(errorMessage(error, 'The photo was not removed. Try again.')),
    });
  };

  return (
    <li
      data-testid={`photo-slot-${slot}`}
      data-filled={String(filled)}
      data-phase={phase}
      className="overflow-hidden rounded-card bg-card shadow-card"
    >
      <h3>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          data-testid={`photo-toggle-${slot}`}
          onClick={onToggle}
          className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-surface"
        >
          <span
            aria-hidden="true"
            className={clsx(
              'flex size-7 shrink-0 items-center justify-center rounded-full border-2',
              filled ? 'border-success bg-success text-white' : 'border-faint bg-card',
            )}
          >
            {filled && <Check size={16} strokeWidth={3} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{label}</span>
            <span className={clsx('block text-label', filled ? 'text-success' : 'text-muted')}>
              {phase === 'preparing'
                ? 'Preparing photo'
                : phase === 'uploading'
                  ? 'Uploading'
                  : filled
                    ? 'Added'
                    : 'Required'}
            </span>
          </span>
          {busy ? (
            <Spinner size={20} className="text-brand-600" />
          ) : (
            <ChevronDown
              size={20}
              strokeWidth={2}
              aria-hidden="true"
              className={clsx('shrink-0 text-muted transition-transform', expanded && 'rotate-180')}
            />
          )}
        </button>
      </h3>

      {/* The input stays mounted while collapsed so a capture in flight is never lost. */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-label={`Take the ${label.toLowerCase()}`}
        data-testid={`photo-input-${slot}`}
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void onFile(file);
        }}
      />

      {expanded && (
        <div id={panelId} className="flex flex-col gap-3 border-t border-line p-4">
          {preview ? (
            <div className="relative overflow-hidden rounded-control bg-sunken">
              <img
                src={preview}
                alt={label}
                data-testid={`photo-preview-${slot}`}
                className="aspect-[4/3] w-full object-cover"
              />
              {phase !== 'idle' && (
                <div
                  role="status"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink/55 text-body font-semibold text-white"
                >
                  <Spinner size={28} />
                  Uploading photo
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              data-testid={`photo-take-${slot}`}
              className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-control border-2 border-dashed border-line bg-surface text-body font-semibold text-brand-700 active:bg-brand-50"
            >
              {phase === 'idle' ? (
                <>
                  <Camera size={32} strokeWidth={2} aria-hidden="true" />
                  Take photo
                </>
              ) : (
                <span role="status" className="flex flex-col items-center gap-2 text-ink-soft">
                  <Spinner size={28} />
                  Preparing photo
                </span>
              )}
            </button>
          )}

          {problem && (
            <p
              role="alert"
              className="text-label font-medium text-danger"
              data-testid={`photo-error-${slot}`}
            >
              {problem}
            </p>
          )}

          {filled && (
            <div className="flex gap-2.5">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={busy}
                data-testid={`photo-retake-${slot}`}
                onClick={() => inputRef.current?.click()}
                icon={<RotateCcw size={18} strokeWidth={2} aria-hidden="true" />}
              >
                Retake
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={phase !== 'idle'}
                loading={remove.isPending}
                data-testid={`photo-remove-${slot}`}
                onClick={onRemove}
                icon={<Trash2 size={18} strokeWidth={2} aria-hidden="true" />}
              >
                Remove
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function PhotosStep(props: StepProps) {
  const { ticket, workflow } = props;
  const runner = useStepRunner(props, 'PHOTOS');
  const slots = requiredPhotoSlots(workflow.key, ticket.plan);
  const photoFor = (slot: PhotoSlot) =>
    ticket.photos.find((p) => p.workflow === workflow.key && p.slot === slot);
  const missing = slots.filter((slot) => !photoFor(slot));
  const finalStep = isLastWorkflow(ticket, workflow.key);

  const [expanded, setExpanded] = useState<PhotoSlot | null>(() => missing[0] ?? null);

  return (
    <StepLayout
      {...props}
      error={runner.error}
      blockedReason={`${plural(missing.length, 'photo')} still needed`}
      primary={{
        label: finalStep ? 'Submit for review' : 'Save and continue',
        icon: finalStep ? <Send size={20} strokeWidth={2} aria-hidden="true" /> : undefined,
        disabled: missing.length > 0,
        loading: runner.isPending,
        onClick: () => runner.run({}),
      }}
    >
      <p
        className="text-label font-semibold text-muted"
        data-testid="photos-progress"
        aria-live="polite"
      >
        {slots.length - missing.length} of {slots.length} photos added
      </p>
      <ul className="flex flex-col gap-3">
        {slots.map((slot) => (
          <PhotoSlotRow
            key={slot}
            {...props}
            slot={slot}
            photo={photoFor(slot)}
            expanded={expanded === slot}
            onToggle={() => setExpanded((current) => (current === slot ? null : slot))}
            onUploaded={() => {
              // Move straight on to the next empty slot.
              const next = slots.find((s) => s !== slot && !photoFor(s));
              setExpanded(next ?? null);
            }}
          />
        ))}
      </ul>
    </StepLayout>
  );
}
