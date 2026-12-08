import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open sheets, bottom to top. Only the top one answers the keyboard. */
const stack: symbol[] = [];
/** The page's own overflow, saved when the first sheet opens and restored when the last closes. */
let pageOverflow = '';

interface SheetProps {
  open: boolean;
  title: string;
  /** Called by the close button, Escape and a tap outside. */
  onClose?: () => void;
  /**
   * `false` removes every way out except the sheet's own actions.
   * Used by the job offer, which must be answered.
   */
  dismissable?: boolean;
  description?: ReactNode;
  children: ReactNode;
  /** Pinned under the scrolling body: the sheet's actions. */
  footer?: ReactNode;
  /** `top` sits above ordinary sheets (job offers interrupt everything). */
  layer?: 'base' | 'top';
  testId?: string;
}

/**
 * A modal panel that slides up from the bottom edge. Traps focus, closes on Escape,
 * restores focus to whatever opened it and locks the page behind it.
 */
export function Sheet({
  open,
  title,
  onClose,
  dismissable = true,
  description,
  children,
  footer,
  layer = 'base',
  testId,
}: SheetProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Latest props for the key handler, so the effect below runs once per open.
  const latest = useRef({ onClose, dismissable });
  useEffect(() => {
    latest.current = { onClose, dismissable };
  });

  useEffect(() => {
    if (!open) return;
    const token = Symbol('sheet');
    stack.push(token);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token || !panel) return;
      if (event.key === 'Escape') {
        if (latest.current.dismissable) {
          event.preventDefault();
          latest.current.onClose?.();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (!panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    if (stack.length === 1) pageOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = stack.indexOf(token);
      if (index !== -1) stack.splice(index, 1);
      if (stack.length === 0) document.body.style.overflow = pageOverflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className={clsx('fixed inset-0', layer === 'top' ? 'z-50' : 'z-40')}>
      <div
        aria-hidden="true"
        data-testid={testId ? `${testId}-backdrop` : undefined}
        className="absolute inset-0 animate-fade-in bg-ink/55"
        onClick={dismissable ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        className={clsx(
          'absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] w-full max-w-app flex-col',
          'animate-sheet-up rounded-t-3xl bg-card shadow-raised outline-none',
        )}
      >
        <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line" />
        <div className="flex shrink-0 items-start gap-2 pt-2 pr-2 pb-1 pl-5">
          <div className="min-w-0 flex-1 py-2">
            <h2 id={titleId} className="text-lg leading-6 font-bold text-ink">
              {title}
            </h2>
            {description && <div className="mt-0.5 text-label text-muted">{description}</div>}
          </div>
          {dismissable && onClose ? (
            <IconButton label="Close" onClick={onClose} data-testid={testId && `${testId}-close`}>
              <X size={22} strokeWidth={2} aria-hidden="true" />
            </IconButton>
          ) : (
            <span className="size-3" />
          )}
        </div>
        <div
          className={clsx('min-h-0 flex-1 overflow-y-auto px-5 pt-1', footer ? 'pb-4' : 'pb-safe')}
        >
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line px-5 pt-3 pb-safe">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
