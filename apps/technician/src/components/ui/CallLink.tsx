import { brand, telHref } from '@fsm/brand';
import clsx from 'clsx';
import { Phone } from 'lucide-react';
import { ButtonLink } from './Button';

interface CallLinkProps {
  phone: string;
  /** Visible text, e.g. "Call fleet owner". */
  children: string;
  /** Who is being called, for screen readers: "Call fleet owner". */
  ariaLabel?: string;
  fullWidth?: boolean;
  className?: string;
  testId?: string;
}

/** Calls are secondary buttons with a phone icon, so they never compete with the primary action. */
export function CallLink({
  phone,
  children,
  ariaLabel,
  fullWidth,
  className,
  testId,
}: CallLinkProps) {
  return (
    <ButtonLink
      href={telHref(phone)}
      aria-label={ariaLabel}
      fullWidth={fullWidth}
      data-testid={testId}
      className={className}
      icon={<Phone size={18} strokeWidth={2} aria-hidden="true" />}
    >
      {children}
    </ButtonLink>
  );
}

/**
 * The "Call us" pill that dials support. `compact` is for inner screens, where a narrow
 * phone shows the icon alone so the title keeps as much room as it can.
 */
export function CallUs({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href={telHref(brand.supportPhone)}
      aria-label={`Call ${brand.name} support`}
      data-testid="call-us"
      className={clsx(
        'inline-flex min-h-12 shrink-0 items-center justify-center',
        compact ? 'min-w-12' : '',
      )}
    >
      <span
        className={clsx(
          'inline-flex h-10 items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50',
          'text-body font-semibold text-brand-700',
          compact ? 'px-3' : 'px-3.5',
        )}
      >
        <Phone size={18} strokeWidth={2} aria-hidden="true" />
        <span className={compact ? 'max-[429px]:sr-only' : undefined}>Call us</span>
      </span>
    </a>
  );
}
