import clsx from 'clsx';
import { X } from 'lucide-react';
import { type ReactNode, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalLayer } from '@/lib/useModalLayer';
import { IconButton } from './Button';

/**
 * Right-hand panel over the page. Traps focus, closes on Escape or a click on the scrim.
 * `header` is the title block; the close button is added for you.
 */
export function Drawer({
  label,
  header,
  children,
  footer,
  onClose,
  testId = 'drawer',
}: {
  /** Accessible name when `header` has no heading to point at. */
  label: string;
  header: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  testId?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  useModalLayer(ref, onClose);

  return createPortal(
    <div className="fixed inset-0 z-40">
      <div
        aria-hidden="true"
        className="animate-fade-in absolute inset-0 bg-ink/35"
        onClick={onClose}
      />
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        className="animate-drawer-in absolute inset-y-0 right-0 flex w-full max-w-[680px] flex-col bg-surface shadow-raised outline-none"
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-line bg-card py-4 pr-4 pl-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="sr-only">
              {label}
            </h2>
            {header}
          </div>
          <IconButton label="Close" onClick={onClose} data-testid="drawer-close">
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <footer className={clsx('shrink-0 border-t border-line bg-card px-6 py-3')}>
            {footer}
          </footer>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}
