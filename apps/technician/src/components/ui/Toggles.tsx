import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useId, type ReactNode } from 'react';

interface SwitchRowProps {
  label: string;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testId?: string;
}

/** A full-width row whose whole surface toggles the switch. */
export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
  testId,
}: SwitchRowProps) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      aria-describedby={description ? `${id}-desc` : undefined}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="flex min-h-12 w-full items-center justify-between gap-4 py-1.5 text-left disabled:opacity-60"
    >
      <span className="min-w-0">
        <span id={`${id}-label`} className="block text-body font-semibold text-ink">
          {label}
        </span>
        {description && (
          <span id={`${id}-desc`} className="block text-label text-muted">
            {description}
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={clsx(
          'relative h-7 w-12 shrink-0 rounded-full transition-colors',
          checked ? 'bg-brand-600' : 'bg-faint',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 left-0.5 size-6 rounded-full bg-card shadow-card transition-transform',
            checked && 'translate-x-5',
          )}
        />
      </span>
    </button>
  );
}

interface CheckRowProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
  testId?: string;
  /** Draw the row as its own bordered card (confirmations) or bare (inside a list). */
  boxed?: boolean;
}

/** A large checkbox with its label; the whole row is the target. */
export function CheckRow({
  checked,
  onChange,
  children,
  disabled,
  testId,
  boxed = true,
}: CheckRowProps) {
  return (
    <label
      className={clsx(
        'flex min-h-13 items-center gap-3 text-body font-medium text-ink',
        boxed && 'rounded-control border bg-card px-3.5 py-2.5',
        boxed && (checked ? 'border-brand-600 bg-brand-50' : 'border-line'),
        disabled && 'opacity-60',
      )}
    >
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className={clsx(
          'flex size-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600',
          checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-faint bg-card',
        )}
      >
        {checked && <Check size={16} strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface ChoiceGridProps<T extends string> {
  label: string;
  options: ReadonlyArray<ChoiceOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  columns?: 2 | 3 | 4;
  testIdPrefix?: string;
}

const COLUMNS: Record<2 | 3 | 4, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-2 min-[400px]:grid-cols-4',
};

/** Pick exactly one of a handful of options, each a big tappable tile. */
export function ChoiceGrid<T extends string>({
  label,
  options,
  value,
  onChange,
  columns = 2,
  testIdPrefix,
}: ChoiceGridProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('grid gap-2.5', COLUMNS[columns])}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={testIdPrefix ? `${testIdPrefix}-${option.value}` : undefined}
            onClick={() => onChange(option.value)}
            className={clsx(
              'relative flex min-h-14 flex-col items-center justify-center gap-1.5 rounded-control border',
              'px-2 py-3 text-center text-body font-semibold transition-colors',
              selected
                ? 'border-brand-600 bg-brand-50 text-brand-800'
                : 'border-line bg-card text-ink active:bg-surface',
            )}
          >
            {option.icon && (
              <span aria-hidden="true" className={selected ? 'text-brand-600' : 'text-muted'}>
                {option.icon}
              </span>
            )}
            <span>{option.label}</span>
            {selected && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-brand-600 text-white"
              >
                <Check size={12} strokeWidth={3} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
