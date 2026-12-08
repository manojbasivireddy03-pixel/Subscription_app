import clsx from 'clsx';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Spinner } from './Spinner';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'lg' | 'md';

interface StyleProps {
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
}

const BASE =
  'inline-flex select-none items-center justify-center gap-2 rounded-control font-semibold ' +
  'transition-colors duration-100 disabled:cursor-not-allowed aria-disabled:cursor-not-allowed';

const VARIANT: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white active:bg-brand-700 disabled:bg-sunken disabled:text-faint ' +
    'aria-disabled:bg-sunken aria-disabled:text-faint',
  secondary:
    'border border-line bg-card text-ink active:bg-surface disabled:text-faint ' +
    'aria-disabled:text-faint',
  danger:
    'border border-danger bg-card text-danger active:bg-danger-soft disabled:border-line ' +
    'disabled:text-faint',
  ghost: 'text-brand-700 active:bg-brand-50 disabled:text-faint',
};

/** Both sizes clear the 48 px tap-target floor; `lg` is the 52 px pinned primary action. */
const SIZE: Record<Size, string> = {
  lg: 'min-h-13 px-5 text-base',
  md: 'min-h-12 px-4 text-body',
};

export function buttonClasses({ variant = 'primary', size = 'md', fullWidth }: StyleProps): string {
  return clsx(BASE, VARIANT[variant], SIZE[size], fullWidth && 'w-full');
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, StyleProps {
  /** Shows a spinner and blocks repeat taps while the action runs. */
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant,
  size,
  fullWidth,
  loading = false,
  icon,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(buttonClasses({ variant, size, fullWidth }), className)}
      {...rest}
    >
      {loading ? <Spinner size={20} /> : icon}
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}

interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement>, StyleProps {
  icon?: ReactNode;
}

/** An anchor that looks like a button: for `tel:` and `mailto:` actions. */
export function ButtonLink({
  variant = 'secondary',
  size,
  fullWidth,
  icon,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <a className={clsx(buttonClasses({ variant, size, fullWidth }), className)} {...rest}>
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </a>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required: an icon alone says nothing to a screen reader. */
  label: string;
}

export function IconButton({
  label,
  className,
  children,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        'inline-flex size-12 shrink-0 items-center justify-center rounded-full text-ink',
        'transition-colors active:bg-sunken disabled:text-faint',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
