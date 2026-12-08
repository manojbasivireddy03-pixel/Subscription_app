import clsx from 'clsx';
import type { ReactNode } from 'react';

/** A small set of exclusive choices as side-by-side cards. Native radios, so arrow keys work. */
export function RadioCards<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  testId,
}: {
  legend: string;
  name: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; description?: ReactNode }>;
  onChange: (value: T) => void;
  /** Group gets this id; each radio gets `<testId>-<value>`. */
  testId?: string;
}) {
  return (
    <fieldset data-testid={testId} data-value={value}>
      <legend className="mb-1.5 text-[13px] font-semibold text-ink-soft">{legend}</legend>
      <div
        className={clsx(
          'grid gap-2.5',
          options.length === 2 || options.length === 4 ? 'grid-cols-2' : 'grid-cols-3',
        )}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-control border border-line bg-card px-3.5 py-3 transition-colors hover:border-faint has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="mt-0.5 size-4 shrink-0 accent-brand-600"
              data-testid={testId ? `${testId}-${option.value}` : undefined}
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">{option.label}</span>
              {option.description ? (
                <span className="mt-0.5 block text-[13px] text-muted">{option.description}</span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
