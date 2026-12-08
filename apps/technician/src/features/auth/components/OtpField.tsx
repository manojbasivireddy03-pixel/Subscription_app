import clsx from 'clsx';
import { useId } from 'react';

interface OtpFieldProps {
  value: string;
  onChange: (digits: string) => void;
  /** Fired once, the moment the sixth digit lands. */
  onComplete: (code: string) => void;
  disabled?: boolean;
  error?: string | null;
}

export const OTP_LENGTH = 6;

/**
 * One well-spaced field rather than six boxes: it works with SMS autofill, paste and
 * password managers, and there is no focus-hopping to get wrong with gloves on.
 */
export function OtpField({ value, onChange, onComplete, disabled, error }: OtpFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label font-semibold text-ink-soft">
        6-digit code
      </label>
      <input
        id={id}
        data-testid="login-otp"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={OTP_LENGTH}
        autoFocus
        disabled={disabled}
        value={value}
        placeholder="••••••"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
          onChange(digits);
          if (digits.length === OTP_LENGTH && digits !== value) onComplete(digits);
        }}
        className={clsx(
          'id-text min-h-16 w-full rounded-control border bg-card pl-[0.6em] text-center text-3xl font-bold',
          'tracking-[0.6em] text-ink placeholder:font-normal placeholder:text-line disabled:bg-sunken',
          error ? 'border-danger' : 'border-line',
        )}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-label font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
