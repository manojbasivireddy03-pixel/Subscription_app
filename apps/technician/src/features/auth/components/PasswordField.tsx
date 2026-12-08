import { Eye, EyeOff } from 'lucide-react';
import { type InputHTMLAttributes, type ReactNode, useState } from 'react';
import { TextField } from '@/components/ui/Field';

/** A password box with a show / hide button, so a long password can be checked on a phone. */
export function PasswordField({
  label,
  hint,
  error,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> & {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <TextField
        label={label}
        hint={hint}
        error={error}
        type={shown ? 'text' : 'password'}
        className="pr-14"
        {...rest}
      />
      <button
        type="button"
        onClick={() => setShown((value) => !value)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute top-[30px] right-1 flex size-11 items-center justify-center rounded-control text-muted active:text-ink"
      >
        {shown ? (
          <EyeOff size={20} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Eye size={20} strokeWidth={2} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
