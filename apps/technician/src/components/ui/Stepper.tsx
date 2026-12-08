import clsx from 'clsx';
import { Check, Minus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

export interface StepperItem {
  key: string;
  /** Short label under the dot, e.g. "Network". */
  label: string;
  state: 'done' | 'current' | 'upcoming' | 'skipped';
  /** Completed steps link to their read-only view. */
  href?: string;
}

const STATE_WORD: Record<StepperItem['state'], string> = {
  done: 'done',
  current: 'current step',
  upcoming: 'not started',
  skipped: 'not required',
};

/** Where you are in the workflow: scrollable dots with short labels. */
export function Stepper({ items, label }: { items: StepperItem[]; label: string }) {
  const currentRef = useRef<HTMLLIElement>(null);
  const currentIndex = items.findIndex((item) => item.state === 'current');
  const currentKey = items[currentIndex]?.key;

  useEffect(() => {
    currentRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [currentKey]);

  /** The track is solid up to the current step, whatever happened to the steps before it. */
  const reached = (index: number) => index <= currentIndex || items[index]?.state === 'done';

  return (
    <nav aria-label={label}>
      <ol className="scrollbar-none flex overflow-x-auto px-2 pt-3 pb-2.5" data-testid="stepper">
        {items.map((item, index) => {
          const dot = (
            <span
              className={clsx(
                'id-text relative z-10 flex size-7 items-center justify-center rounded-full border-2 text-label font-bold',
                item.state === 'done' && 'border-success bg-success text-white',
                item.state === 'current' && 'border-brand-600 bg-brand-600 text-white',
                item.state === 'upcoming' && 'border-line bg-card text-faint',
                item.state === 'skipped' && 'border-line bg-sunken text-faint',
              )}
            >
              {item.state === 'done' ? (
                <Check size={14} strokeWidth={3} aria-hidden="true" />
              ) : item.state === 'skipped' ? (
                <Minus size={14} strokeWidth={3} aria-hidden="true" />
              ) : (
                index + 1
              )}
            </span>
          );
          const body = (
            <>
              {dot}
              <span
                className={clsx(
                  'mt-1.5 block text-label whitespace-nowrap',
                  item.state === 'current' ? 'font-bold text-brand-700' : 'font-medium',
                  item.state === 'done' && 'text-ink-soft',
                  (item.state === 'upcoming' || item.state === 'skipped') && 'text-faint',
                )}
              >
                {item.label}
              </span>
              <span className="sr-only">, {STATE_WORD[item.state]}</span>
            </>
          );
          return (
            <li
              key={item.key}
              ref={item.state === 'current' ? currentRef : undefined}
              aria-current={item.state === 'current' ? 'step' : undefined}
              data-testid={`stepper-${item.key}`}
              data-state={item.state}
              className="relative min-w-[4.75rem] shrink-0 px-2 text-center"
            >
              {/* Each step draws the track from its own edges to its dot, so steps of any
                  width join up. */}
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className={clsx(
                    'absolute top-3.5 right-1/2 left-0 h-0.5 -translate-y-1/2',
                    reached(index) ? 'bg-success' : 'bg-line',
                  )}
                />
              )}
              {index < items.length - 1 && (
                <span
                  aria-hidden="true"
                  className={clsx(
                    'absolute top-3.5 right-0 left-1/2 h-0.5 -translate-y-1/2',
                    reached(index + 1) ? 'bg-success' : 'bg-line',
                  )}
                />
              )}
              {item.href ? (
                <Link to={item.href} className="flex flex-col items-center rounded-md">
                  {body}
                </Link>
              ) : (
                <span className="flex flex-col items-center">{body}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
