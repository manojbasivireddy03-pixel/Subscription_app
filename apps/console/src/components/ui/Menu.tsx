import clsx from 'clsx';
import { EllipsisVertical, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  label: string;
  /** One line under the label saying what it does. */
  hint?: string;
  icon: LucideIcon;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  testId?: string;
}

const WIDTH = 256;

/**
 * A "more actions" button with a small list of actions. The list is drawn above the page, so a
 * scrolling table does not cut it off. Closes on Escape, a click elsewhere, scroll or resize.
 */
export function ActionMenu({
  label,
  items,
  testId,
}: {
  /** Accessible name of the button, e.g. "Actions for Murugan Transports". */
  label: string;
  items: MenuItem[];
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const rect = button.current.getBoundingClientRect();
    const height = list.current?.offsetHeight ?? 0;
    const below = rect.bottom + 4;
    const top = below + height > window.innerHeight - 8 ? rect.top - height - 4 : below;
    setPosition({ top, left: Math.max(8, rect.right - WIDTH) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = () => setOpen(false);
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
        button.current?.focus();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const options = [
        ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
      ];
      const index = options.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      options[(index + step + options.length) % options.length]?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        data-testid={testId}
        className={clsx(
          'inline-flex size-9 items-center justify-center rounded-control text-ink-soft transition-colors hover:bg-sunken',
          open && 'bg-sunken text-ink',
        )}
      >
        <EllipsisVertical size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {open
        ? createPortal(
            <div
              ref={list}
              id={menuId}
              role="menu"
              aria-label={label}
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: WIDTH,
                visibility: position ? 'visible' : 'hidden',
              }}
              className="fixed z-50 rounded-card border border-line bg-card p-1.5 shadow-lg"
            >
              {items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      item.onSelect();
                    }}
                    data-testid={item.testId}
                    className={clsx(
                      'flex w-full items-start gap-3 rounded-control px-3 py-2 text-left transition-colors focus:outline-none',
                      item.tone === 'danger'
                        ? 'hover:bg-danger-soft focus:bg-danger-soft'
                        : 'hover:bg-surface focus:bg-surface',
                    )}
                  >
                    <Icon
                      size={16}
                      strokeWidth={2}
                      aria-hidden="true"
                      className={clsx(
                        'mt-0.5 shrink-0',
                        item.tone === 'danger' ? 'text-danger' : 'text-ink-soft',
                      )}
                    />
                    <span className="min-w-0">
                      <span
                        className={clsx(
                          'block text-sm font-semibold',
                          item.tone === 'danger' ? 'text-danger' : 'text-ink',
                        )}
                      >
                        {item.label}
                      </span>
                      {item.hint ? (
                        <span className="block text-[12px] leading-snug text-muted">
                          {item.hint}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
