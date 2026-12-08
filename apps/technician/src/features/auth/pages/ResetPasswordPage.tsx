import { brand } from '@fsm/brand';
import logoUrl from '@fsm/brand/logo-on-light.png';
import { NewPassword } from '@fsm/contract';
import { CircleCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { errorMessage } from '@/lib/errors';
import { paths } from '@/lib/paths';
import { PasswordField } from '../components/PasswordField';
import { useResetPassword } from '../queries';

/** Opened from the "set your password" email: choose a new password for email sign-in. */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const reset = useResetPassword();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = NewPassword.safeParse(password);
    const next: typeof errors = {};
    if (!parsed.success)
      next.password = parsed.error.issues[0]?.message ?? 'Choose a longer password';
    if (confirm !== password) next.confirm = 'The two passwords do not match.';
    setErrors(next);
    if (next.password || next.confirm) return;
    reset.mutate({ token, password });
  };

  const toEmailSignIn = () => navigate(paths.login, { replace: true, state: { method: 'email' } });

  return (
    <main className="flex flex-1 flex-col px-5 pt-safe pb-safe" data-testid="reset-password-page">
      <div className="flex flex-col items-center pt-14 pb-9 text-center">
        <img src={logoUrl} alt={brand.name} className="h-12 w-auto" />
        <h1 className="sr-only">{brand.name}</h1>
      </div>

      {reset.isSuccess ? (
        <div
          className="flex flex-col items-center gap-4 text-center"
          data-testid="reset-password-done"
        >
          <CircleCheck size={48} strokeWidth={1.75} aria-hidden="true" className="text-success" />
          <div>
            <h2 className="text-lg font-bold text-ink">Password set</h2>
            <p className="mt-1 text-body text-ink-soft">
              Sign in with your email address and the new password. Your phone code still works too.
            </p>
          </div>
          <Button size="lg" fullWidth onClick={toEmailSignIn} data-testid="reset-password-sign-in">
            Sign in with email
          </Button>
        </div>
      ) : !token ? (
        <div className="flex flex-col gap-5">
          <Notice tone="danger" title="This link is not complete">
            Open the link straight from the email, or ask for a new one with “Forgot password?” on
            the sign-in screen.
          </Notice>
          <Button variant="secondary" size="lg" fullWidth onClick={toEmailSignIn}>
            Go to sign in
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-bold text-ink">Set a new password</h2>
            <p className="mt-0.5 text-body text-ink-soft">
              Use at least 10 characters. You will sign in with your email address and this
              password.
            </p>
          </div>
          {reset.isError ? (
            <Notice tone="danger" role="alert" title="Password not set">
              {errorMessage(reset.error, 'We could not set your password.')}
            </Notice>
          ) : null}
          <PasswordField
            label="New password"
            autoComplete="new-password"
            autoFocus
            value={password}
            error={errors.password}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors({});
            }}
            data-testid="reset-password-new"
          />
          <PasswordField
            label="Type it again"
            autoComplete="new-password"
            value={confirm}
            error={errors.confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              setErrors({});
            }}
            data-testid="reset-password-confirm"
          />
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={reset.isPending}
            data-testid="reset-password-submit"
          >
            Set password
          </Button>
        </form>
      )}
    </main>
  );
}
