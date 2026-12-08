import clsx from 'clsx';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

const CONTROL =
  'min-h-13 w-full rounded-control border bg-card px-3.5 text-base text-ink ' +
  'placeholder:text-faint disabled:bg-sunken disabled:text-faint';

function controlClasses(invalid: boolean, className?: string): string {
  return clsx(CONTROL, invalid ? 'border-danger' : 'border-line', className);
}

interface FieldShellProps {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}

function FieldShell({ id, label, hint, error, children, className }: FieldShellProps) {
  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-label font-semibold text-ink-soft">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-label font-medium text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-label text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** Rendered inside the field on the left (a dial prefix). */
  leading?: ReactNode;
  /** Rendered inside the field on the right (a unit, a tick). */
  trailing?: ReactNode;
  fieldClassName?: string;
}

export function TextField({
  label,
  hint,
  error,
  leading,
  trailing,
  className,
  fieldClassName,
  ...rest
}: TextFieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} className={fieldClassName}>
      <div className="relative">
        {leading && (
          <div className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted">
            {leading}
          </div>
        )}
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={controlClasses(
            Boolean(error),
            clsx(leading && 'pl-14', trailing && 'pr-14', className),
          )}
          {...rest}
        />
        {trailing && (
          <div className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted">
            {trailing}
          </div>
        )}
      </div>
    </FieldShell>
  );
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  placeholder?: string;
  options: ReadonlyArray<{ value: string; label: string }>;
}

/** The phone's own picker: large, familiar and workable with gloves. */
export function SelectField({
  label,
  hint,
  error,
  placeholder,
  options,
  className,
  ...rest
}: SelectFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        className={controlClasses(Boolean(error), className)}
        {...rest}
      >
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

interface TextAreaFieldProps {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  testId?: string;
}

export function TextAreaField({
  label,
  hint,
  value,
  onChange,
  maxLength,
  placeholder,
  testId,
}: TextAreaFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint}>
      <textarea
        id={id}
        rows={3}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        data-testid={testId}
        onChange={(e) => onChange(e.target.value)}
        className={controlClasses(false, 'py-3')}
      />
    </FieldShell>
  );
}
