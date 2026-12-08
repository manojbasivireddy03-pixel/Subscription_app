import { brand } from '@fsm/brand';
import darkLogoUrl from '@fsm/brand/logo-on-dark.png';
import lightLogoUrl from '@fsm/brand/logo-on-light.png';
import { LoginBody, Phone } from '@fsm/contract';
import { type FormEvent, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { LoginRedirectState } from '@/app/guards';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { useConfig } from '@/features/config/queries';
import { errorMessage } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { useSession } from '@/lib/session';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { useLogin } from '../queries';

/** Seeded accounts offered as one-click fills when the API runs in demo mode. */
const DEMO_ACCOUNTS = [
  { key: 'sales', label: 'Sales', email: 'sales@example.com' },
  { key: 'admin', label: 'Admin', email: 'admin@example.com' },
] as const;
const DEMO_PASSWORD = 'demo1234';

/** In production the technician app is served at the origin root; in dev it has its own port. */
const TECHNICIAN_APP_URL = import.meta.env.DEV ? 'http://localhost:5173/' : '/';

const LABELS = { email: 'Email', password: 'Password' };

function TechnicianNotice() {
  return (
    <Notice tone="warning" role="alert" data-testid="login-technician-notice">
      The console is for office staff. Technicians sign in to the technician app with their phone
      number.{' '}
      <a className="font-bold underline" href={TECHNICIAN_APP_URL}>
        Open the technician app
      </a>
    </Notice>
  );
}

export function LoginPage() {
  useDocumentTitle('Sign in');
  const navigate = useNavigate();
  const location = useLocation();
  const redirect = (location.state ?? {}) as LoginRedirectState;
  const token = useSession((state) => state.token);
  const user = useSession((state) => state.user);
  const signIn = useSession((state) => state.signIn);
  const config = useConfig();
  const login = useLogin();

  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [technician, setTechnician] = useState(redirect.reason === 'technician');

  if (token && user && user.role !== 'TECHNICIAN') {
    return <Navigate to={redirect.from ?? '/'} replace />;
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTechnician(false);
    const values = { email: email.trim(), password };
    // A phone number in the email box is a technician looking for their own app.
    if (Phone.safeParse(values.email).success) {
      setErrors({});
      login.reset();
      setTechnician(true);
      return;
    }
    const parsed = LoginBody.safeParse(values);
    if (!parsed.success) {
      const next = zodFieldErrors(parsed.error, values, LABELS);
      setErrors(next);
      focusFirstError(formRef.current, next);
      return;
    }
    setErrors({});
    login.mutate(parsed.data, {
      onSuccess: (session) => {
        if (session.user.role === 'TECHNICIAN') {
          setTechnician(true);
          return;
        }
        signIn(session);
        void navigate(redirect.from ?? '/', { replace: true });
      },
    });
  };

  const fillDemo = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword(DEMO_PASSWORD);
    setErrors({});
    setTechnician(false);
    login.reset();
  };

  return (
    <div className="grid min-h-screen bg-card lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-chrome p-12 text-white lg:flex">
        {/* A soft glow of the logo orange, rising from the corner like the road in the logo. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-40 -bottom-40 size-[34rem] rounded-full bg-brand-500/18 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-brand-400 to-transparent"
        />
        <img src={darkLogoUrl} alt={brand.name} className="relative h-11 w-auto self-start" />
        <div className="relative max-w-md">
          <p className="text-[40px] leading-[1.1] font-bold tracking-tight">
            {/* The tagline's last word in the logo orange. */}
            {brand.tagline.split(' ').slice(0, -1).join(' ')}{' '}
            <span className="text-brand-500">{brand.tagline.split(' ').at(-1)}</span>
          </p>
          <ul className="mt-8 space-y-3.5 text-[15px] leading-relaxed text-white/80">
            {[
              'Sales records a purchase and the installation jobs raise themselves.',
              'Every job reaches the technicians in its city at once.',
              'Admins look after plans, renewals, technicians and device stock.',
            ].map((line) => (
              <li key={line} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 size-2 shrink-0 rounded-full bg-brand-500 ring-4 ring-brand-500/20"
                />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-[13px] text-white/60">
          Need help signing in? Write to{' '}
          <a className="font-semibold text-white underline" href={`mailto:${brand.supportEmail}`}>
            {brand.supportEmail}
          </a>
        </p>
      </section>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <img src={lightLogoUrl} alt={brand.name} className="mb-8 h-9 w-auto lg:hidden" />
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
            Sign in to {brand.consoleName}
          </h1>
          <p className="mt-2 text-sm text-muted">Use your work email and password.</p>

          <form ref={formRef} noValidate onSubmit={submit} className="mt-8 space-y-4">
            {technician ? <TechnicianNotice /> : null}
            {login.isError ? (
              <Notice tone="danger" role="alert" data-testid="login-error">
                {errorMessage(login.error)}
              </Notice>
            ) : null}
            <TextField
              label="Email"
              name="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={errors.email}
              data-testid="login-email"
            />
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={errors.password}
              data-testid="login-password"
            />
            <Button
              type="submit"
              variant="primary"
              loading={login.isPending}
              className="h-11 w-full"
              data-testid="login-submit"
            >
              Sign in
            </Button>
          </form>

          {config.data?.otpDevMode ? (
            <div className="mt-8 border-t border-line pt-5" data-testid="demo-accounts">
              <p className="text-[13px] font-semibold text-ink-soft">Demo accounts</p>
              <p className="mt-0.5 text-[13px] text-muted">
                Pick one to fill in its email and password.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <button
                    key={account.key}
                    type="button"
                    onClick={() => fillDemo(account.email)}
                    aria-pressed={email === account.email}
                    data-testid={`demo-${account.key}`}
                    className="rounded-full border border-line bg-card px-3.5 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:border-brand-300 hover:bg-brand-50 aria-pressed:border-brand-500 aria-pressed:bg-brand-50 aria-pressed:text-brand-700"
                  >
                    {account.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
