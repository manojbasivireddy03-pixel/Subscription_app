import clsx from 'clsx';
import { Circle, CircleCheck } from 'lucide-react';

export interface ChecklistItem {
  label: string;
  /** null while the reading it depends on is not known yet. */
  ok: boolean | null;
}

/**
 * "What must be true" for a check, ticking live as readings change. It is a guide for
 * the technician; whether the step passes is always the server's decision.
 */
export function Checklist({
  items,
  title = 'To pass this check',
}: {
  items: ChecklistItem[];
  title?: string;
}) {
  return (
    <section className="rounded-card bg-card p-4 shadow-card" data-testid="checklist">
      <h3 className="text-label font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <ul className="mt-2 flex flex-col gap-2.5">
        {items.map((item) => (
          <li
            key={item.label}
            data-ok={item.ok === null ? 'unknown' : String(item.ok)}
            className="flex items-start gap-2.5"
          >
            {item.ok ? (
              <CircleCheck
                size={22}
                strokeWidth={2}
                aria-hidden="true"
                className="mt-px shrink-0 text-success"
              />
            ) : (
              <Circle
                size={22}
                strokeWidth={2}
                aria-hidden="true"
                className="mt-px shrink-0 text-faint"
              />
            )}
            <span className={clsx('text-body', item.ok ? 'font-medium text-ink' : 'text-ink-soft')}>
              {item.label}
              <span className="sr-only">{item.ok ? ' (met)' : ' (not met yet)'}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
