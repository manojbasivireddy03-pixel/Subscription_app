import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalLayer } from '@/lib/useModalLayer';

export interface LightboxImage {
  id: string;
  src: string;
  title: string;
  caption?: string;
}

/** Full-screen photo viewer. Arrow keys move between photos, Escape closes. */
export function Lightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: LightboxImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModalLayer(ref, onClose);
  const count = images.length;
  const image = images[index];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (count < 2) return;
      if (event.key === 'ArrowRight') onIndexChange((index + 1) % count);
      if (event.key === 'ArrowLeft') onIndexChange((index - 1 + count) % count);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [count, index, onIndexChange]);

  if (!image) return null;
  const navButton =
    'flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20';

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={`Photo: ${image.title}`}
      tabIndex={-1}
      data-testid="lightbox"
      className="animate-fade-in fixed inset-0 z-50 flex flex-col bg-ink/95 outline-none"
    >
      <div className="flex shrink-0 items-center gap-4 px-6 py-4 text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">{image.title}</p>
          {image.caption ? (
            <p className="truncate text-[13px] text-white/70">{image.caption}</p>
          ) : null}
        </div>
        {count > 1 ? (
          <p className="text-[13px] text-white/70 tabular-nums">
            {index + 1} of {count}
          </p>
        ) : null}
        <button
          type="button"
          aria-label="Close photo"
          className={navButton}
          onClick={onClose}
          data-autofocus
          data-testid="lightbox-close"
        >
          <X size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-4 px-6 pb-6" onClick={onClose}>
        {count > 1 ? (
          <button
            type="button"
            aria-label="Previous photo"
            className={navButton}
            onClick={(event) => {
              event.stopPropagation();
              onIndexChange((index - 1 + count) % count);
            }}
          >
            <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
        <div className="flex h-full min-w-0 flex-1 items-center justify-center">
          <img
            key={image.id}
            src={image.src}
            alt={image.title}
            onClick={(event) => event.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        </div>
        {count > 1 ? (
          <button
            type="button"
            aria-label="Next photo"
            className={navButton}
            onClick={(event) => {
              event.stopPropagation();
              onIndexChange((index + 1) % count);
            }}
          >
            <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
