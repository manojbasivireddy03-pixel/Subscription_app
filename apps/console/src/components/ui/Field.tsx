import clsx from 'clsx';
import { ChevronDown, CircleAlert } from 'lucide-react';
import {
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from 'react';

const CONTROL =
  'w-full rounded-control border bg-card px-3 text-sm text-ink placeholder:text-faint transition-colors disabled:bg-sunken disabled:text-muted';
const CONTROL_OK = 'border-line hover:border-faint focus:border-brand-500';
const CONTROL_BAD = 'border-danger';

interface FieldChrome {
  label: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | undefined;
  /** Marks the field as optional next to its label. */
  optional?: boolean;
  /** Class for the wrapper, e.g. grid column spans. */
  wrapperClassName?: string;
}

function describedBy(id: string, hint: ReactNode, error: string | undefined): string | undefined {
  const ids = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean);
  return ids.length ? ids.join(' ') : undefined;
}

function FieldFrame({
  id,
  name,
  label,
  hideLabel,
  hint,
  error,
  optional,
  wrapperClassName,
  children,
}: FieldChrome & { id: string; name?: string | undefined; children: ReactNode }) {
  return (
    <div className={clsx('min-w-0', wrapperClassName)}>
      <label
        htmlFor={id}
        className={clsx(
          'mb-1.5 block text-[13px] font-semibold text-ink-soft',
          hideLabel && 'sr-only',
        )}
      >
        {label}
        {optional ? <span className="ml-1 font-normal text-muted">(optional)</span> : null}
      </label>
      {children}
      {error ? (
        <p
          id={`${id}-error`}
          data-testid={name ? `error-${name}` : undefined}
          className="mt-1.5 flex items-start gap-1.5 text-[13px] text-danger"
        >
          <CircleAlert size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type TextFieldProps = FieldChrome &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
    ref?: Ref<HTMLInputElement>;
    /** Icon or unit shown inside the field, on the left. */
    leading?: ReactNode;
    /** Render ids, numbers and IMEIs with tabular figures. */
    codeLike?: boolean;
  };

export function TextField({
  label,
  hideLabel,
  hint,
  error,
  optional,
  wrapperClassName,
  className,
  leading,
  codeLike,
  ref,
  ...rest
}: TextFieldProps) {
  const id = useId();
  return (
    <FieldFrame
      id={id}
      name={rest.name}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      optional={optional}
      wrapperClassName={wrapperClassName}
    >
      <div className="relative">
        {leading ? (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
            {leading}
          </span>
        ) : null}
        <input
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className={clsx(
            CONTROL,
            'h-10',
            error ? CONTROL_BAD : CONTROL_OK,
            leading && 'pl-9',
            codeLike && 'code-like',
            className,
          )}
          {...rest}
        />
      </div>
    </FieldFrame>
  );
}

type SelectFieldProps = FieldChrome &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & { ref?: Ref<HTMLSelectElement> };

export function SelectField({
  label,
  hideLabel,
  hint,
  error,
  optional,
  wrapperClassName,
  className,
  children,
  ref,
  ...rest
}: SelectFieldProps) {
  const id = useId();
  return (
    <FieldFrame
      id={id}
      name={rest.name}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      optional={optional}
      wrapperClassName={wrapperClassName}
    >
      <div className="relative">
        <select
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className={clsx(
            CONTROL,
            'h-10 appearance-none pr-9',
            error ? CONTROL_BAD : CONTROL_OK,
            className,
          )}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          size={16}
          strokeWidth={2}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
        />
      </div>
    </FieldFrame>
  );
}

type TextAreaFieldProps = FieldChrome &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & { ref?: Ref<HTMLTextAreaElement> };

export function TextAreaField({
  label,
  hideLabel,
  hint,
  error,
  optional,
  wrapperClassName,
  className,
  ref,
  ...rest
}: TextAreaFieldProps) {
  const id = useId();
  return (
    <FieldFrame
      id={id}
      name={rest.name}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      optional={optional}
      wrapperClassName={wrapperClassName}
    >
      <textarea
        ref={ref}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={clsx(
          CONTROL,
          'min-h-[88px] resize-y py-2.5 leading-relaxed',
          error ? CONTROL_BAD : CONTROL_OK,
          className,
        )}
        {...rest}
      />
    </FieldFrame>
  );
}

type SwitchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> & {
  label: string;
  description?: ReactNode;
  ref?: Ref<HTMLInputElement>;
};

/** A real checkbox drawn as a switch: label and description to the left, state to the right. */
export function SwitchField({ label, description, className, ref, ...rest }: SwitchFieldProps) {
  const id = useId();
  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-4 rounded-control border border-line bg-card px-3.5 py-3',
        rest.disabled && 'opacity-60',
        className,
      )}
    >
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-semibold text-ink">
          {label}
        </label>
        {description ? (
          <p id={`${id}-description`} className="mt-0.5 text-[13px] text-muted">
            {description}
          </p>
        ) : null}
      </div>
      <input
        ref={ref}
        id={id}
        type="checkbox"
        role="switch"
        aria-describedby={description ? `${id}-description` : undefined}
        className="relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-faint transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:shadow-card before:transition-transform checked:bg-brand-600 checked:before:translate-x-5 disabled:cursor-not-allowed"
        {...rest}
      />
    </div>
  );
}
