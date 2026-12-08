import {
  PHOTO_SLOT_LABEL,
  type Photo,
  type PhotoSlot,
  requiredPhotoSlots,
  type TicketDetail,
  WORKFLOW_LABEL,
  type WorkflowKey,
} from '@fsm/contract';
import clsx from 'clsx';
import { CircleCheck, ImageOff, Images } from 'lucide-react';
import { useState } from 'react';
import { Lightbox, type LightboxImage } from '@/components/ui/Lightbox';
import { EmptyState } from '@/components/ui/States';
import { api } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';

interface Slot {
  workflow: WorkflowKey;
  slot: PhotoSlot;
  required: boolean;
  photo: Photo | null;
}

/** Required slots of every workflow in order, each with its photo if uploaded, then any extras. */
function photoSlots(ticket: TicketDetail): Array<{ workflow: WorkflowKey; slots: Slot[] }> {
  return [...ticket.workflows]
    .sort((a, b) => a.position - b.position)
    .map((workflow) => {
      const required = requiredPhotoSlots(workflow.key, ticket.plan);
      const mine = ticket.photos.filter((photo) => photo.workflow === workflow.key);
      const slots: Slot[] = required.map((slot) => ({
        workflow: workflow.key,
        slot,
        required: true,
        photo: mine.find((photo) => photo.slot === slot) ?? null,
      }));
      for (const photo of mine) {
        if (!required.includes(photo.slot)) {
          slots.push({ workflow: workflow.key, slot: photo.slot, required: false, photo });
        }
      }
      return { workflow: workflow.key, slots };
    });
}

function Thumb({
  slot,
  size,
  onOpen,
}: {
  slot: Slot;
  size: 'small' | 'large';
  onOpen: (photoId: string) => void;
}) {
  const label = PHOTO_SLOT_LABEL[slot.slot];
  const frame = clsx(
    'relative w-full overflow-hidden rounded-control',
    size === 'large' ? 'aspect-[4/3]' : 'aspect-square',
  );
  return (
    <figure
      className="min-w-0"
      data-testid={`photo-${slot.workflow}-${slot.slot}`}
      data-state={slot.photo ? 'present' : 'missing'}
    >
      {slot.photo ? (
        <button
          type="button"
          onClick={() => slot.photo && onOpen(slot.photo.id)}
          className={clsx(frame, 'group block bg-sunken')}
          aria-label={`Open ${label}`}
        >
          <img
            src={api.absoluteUrl(slot.photo.url)}
            alt={label}
            loading="lazy"
            className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        </button>
      ) : (
        <div
          className={clsx(
            frame,
            'flex flex-col items-center justify-center gap-1.5 border border-dashed border-faint bg-surface text-muted',
          )}
        >
          <ImageOff size={20} strokeWidth={2} aria-hidden="true" />
          <span className="text-[13px] font-semibold">Not uploaded</span>
        </div>
      )}
      <figcaption className="mt-1.5 text-[13px] leading-snug">
        <span className={clsx('font-semibold', slot.photo ? 'text-ink' : 'text-ink-soft')}>
          {label}
        </span>
        {size === 'large' && slot.photo ? (
          <span className="block text-muted">
            {formatDateTime(slot.photo.createdAt)}, {formatBytes(slot.photo.sizeBytes)}
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}

/**
 * Photos grouped by workflow, one tile per required slot so a missing photo is as visible
 * as a present one. Click a photo to open it full screen.
 */
export function PhotoGallery({
  ticket,
  size = 'small',
}: {
  ticket: TicketDetail;
  size?: 'small' | 'large';
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const groups = photoSlots(ticket);
  const allPhotos = groups
    .flatMap((group) => group.slots)
    .flatMap((slot) => (slot.photo ? [slot] : []));

  const images: LightboxImage[] = allPhotos.map((slot) => ({
    id: slot.photo?.id ?? '',
    src: api.absoluteUrl(slot.photo?.url ?? ''),
    title: PHOTO_SLOT_LABEL[slot.slot],
    caption: `${WORKFLOW_LABEL[slot.workflow]}, uploaded ${formatDateTime(slot.photo?.createdAt)}`,
  }));
  const openIndex = images.findIndex((image) => image.id === openId);

  if (size === 'small' && ticket.photos.length === 0) {
    return (
      <EmptyState
        icon={Images}
        title="No photos yet"
        description="Photos appear here as the technician uploads them on the last step."
        className="py-6"
      />
    );
  }

  return (
    <div className="space-y-6" data-testid="photo-gallery">
      {groups.map((group) => {
        const required = group.slots.filter((slot) => slot.required);
        const present = required.filter((slot) => slot.photo).length;
        const complete = present === required.length;
        return (
          <div key={group.workflow}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">{WORKFLOW_LABEL[group.workflow]}</p>
              <p
                className={clsx(
                  'flex items-center gap-1.5 text-[13px] font-semibold',
                  complete ? 'text-success' : 'text-warning',
                )}
                data-testid={`photo-count-${group.workflow}`}
              >
                {complete ? <CircleCheck size={14} strokeWidth={2} aria-hidden="true" /> : null}
                {present} of {required.length} required photos
              </p>
            </div>
            <div
              className={clsx(
                'grid gap-x-3 gap-y-4',
                size === 'large' ? 'grid-cols-2 xl:grid-cols-3' : 'grid-cols-3 sm:grid-cols-4',
              )}
            >
              {group.slots.map((slot) => (
                <Thumb key={slot.slot} slot={slot} size={size} onOpen={setOpenId} />
              ))}
            </div>
          </div>
        );
      })}
      {openIndex !== -1 ? (
        <Lightbox
          images={images}
          index={openIndex}
          onIndexChange={(index) => setOpenId(images[index]?.id ?? null)}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}
