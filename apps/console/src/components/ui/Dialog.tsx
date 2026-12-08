import clsx from 'clsx';
import { X } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalLayer } from '@/lib/useModalLayer';
import { Button, IconButton } from './Button';

const WIDTH = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' } as const;

/**
 * Centred modal. Traps focus and closes on Escape or a click outside.
 * Pass `onSubmit` to make the whole dialog a form (Enter submits, footer holds the actions).
 */
export function Dialog({
  title,
  description,
  children,
  footer,
  onClose,
  onSubmit,
  size = 'sm',
  testId,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  size?: keyof typeof WIDTH;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useModalLayer(ref, onClose);

  const body = (
    <>
      <header className="flex shrink-0 items-start gap-3 pt-5 pr-3 pl-6">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-lg leading-snug font-bold text-ink">
            {title}
          </h2>
          {description ? (
            <p id={descriptionId} className="mt-1 text-sm text-muted">
              {description}
            </p>
          ) : null}
        </div>
        <IconButton label="Close" onClick={onClose}>
          <X size={20} strokeWidth={2} aria-hidden="true" />
        </IconButton>
      </header>
      {children ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-1">{children}</div>
      ) : null}
      <footer className="flex shrink-0 items-center justify-end gap-2 px-6 pt-5 pb-5">
        {footer}
      </footer>
    </>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <div
        aria-hidden="true"
        className="animate-fade-in absolute inset-0 bg-ink/45"
        onClick={onClose}
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        data-testid={testId}
        className={clsx(
          'animate-pop-in relative flex max-h-full w-full flex-col rounded-card bg-card shadow-raised outline-none',
          WIDTH[size],
        )}
      >
        {onSubmit ? (
          <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            {body}
          </form>
        ) : (
          body
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Yes / no question before something that cannot be undone. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Keep as is',
  tone = 'danger',
  pending = false,
  onConfirm,
  onClose,
  children,
  confirmTestId = 'confirm-accept',
}: {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
  confirmTestId?: string;
}) {
  return (
    <Dialog
      title={title}
      description={description}
      onClose={onClose}
      testId="confirm-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={pending} data-testid="confirm-cancel">
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            loading={pending}
            onClick={onConfirm}
            data-autofocus
            data-testid={confirmTestId}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
