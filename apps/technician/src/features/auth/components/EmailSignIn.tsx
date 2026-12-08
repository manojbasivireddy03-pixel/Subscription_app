import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { errorMessage, isApiError } from '@/lib/errors';
import { paths } from '@/lib/paths';
import { useSession } from '@/lib/session';
import { usePasswordLogin } from '../queries';
import { PasswordField } from './PasswordField';

/** Sign in with email and password, for technicians who have set a password. */
export function EmailSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const signIn = useSession((state) => state.signIn);
  const login = usePasswordLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ email?: string; password?: string; form?: string }>({});

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof error = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = 'Enter your email address.';
    if (!password) next.password = 'Enter your password.';
    setError(next);
    if (next.email || next.password) return;
    login.mutate(
      { email: email.trim(), password },
      {
        onSuccess: (session) => {
          if (session.user.role !== 'TECHNICIAN') {
            setError({
              form: 'This app is for technicians. Staff sign in to the console instead.',
            });
            return;
          }
          signIn(session);
          onSignedIn();
        },
        onError: (failure) =>
          setError({
            form: isApiError(failure, 'INVALID_CREDENTIALS')
              ? 'Email or password is not correct. Forgot it? Tap “Forgot password?” below.'
              : errorMessage(failure, 'We could not sign you in.'),
          }),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-bold text-ink">Sign in with email</h2>
        <p className="mt-0.5 text-body text-ink-soft">
          Use your email address and the password your admin gave you, or one you set yourself.
        </p>
      </div>
      <TextField
        label="Email address"
        type="email"
        inputMode="email"
        autoComplete="username"
        autoCapitalize="none"
        autoFocus
        value={email}
        error={error.email}
        onChange={(event) => {
          setEmail(event.target.value);
          setError({});
        }}
        data-testid="login-email"
      />
      <PasswordField
        label="Password"
        autoComplete="current-password"
        value={password}
        error={error.password ?? error.form}
        onChange={(event) => {
          setPassword(event.target.value);
          setError({});
        }}
        data-testid="login-password"
      />
      <Button
        type="submit"
        size="lg"
        fullWidth
        loading={login.isPending}
        data-testid="login-email-submit"
      >
        Sign in
      </Button>
      <Link
        to={paths.forgotPassword}
        className="-my-2 self-center py-3 text-body font-semibold text-brand-700 underline underline-offset-2"
        data-testid="login-forgot-password"
      >
        Forgot password?
      </Link>
    </form>
  );
}
