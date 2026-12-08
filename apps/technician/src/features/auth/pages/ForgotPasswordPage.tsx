import { brand } from '@fsm/brand';
import logoUrl from '@fsm/brand/logo-on-light.png';
import { ForgotPasswordBody } from '@fsm/contract';
import { ArrowLeft, FlaskConical, MailCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { errorMessage } from '@/lib/errors';
import { paths } from '@/lib/paths';
import { useForgotPassword } from '../queries';

/** A technician who forgot their password asks for an email with a link to set a new one. */
export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const forgot = useForgotPassword();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devLink, setDevLink] = useState<string | null>(null);

  const toEmailSignIn = () => navigate(paths.login, { replace: true, state: { method: 'email' } });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = ForgotPasswordBody.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email address');
      return;
    }
    forgot.mutate(parsed.data.email, {
      onSuccess: (answer) => {
        setSentTo(parsed.data.email);
        setDevLink(answer.devLink ?? null);
      },
      onError: (failure) => setError(errorMessage(failure, 'We could not send the email.')),
    });
  };

  return (
    <main className="flex flex-1 flex-col px-5 pt-safe pb-safe" data-testid="forgot-password-page">
      <div className="pt-3">
        <button
          type="button"
          onClick={toEmailSignIn}
          data-testid="forgot-password-back"
          className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-body font-semibold text-brand-700 active:bg-sunken"
        >
          <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />
          Back to sign in
        </button>
      </div>
      <div className="flex flex-col items-center pt-6 pb-8 text-center">
        <img src={logoUrl} alt={brand.name} className="h-12 w-auto" />
        <h1 className="sr-only">{brand.name}</h1>
      </div>

      {sentTo ? (
        <div className="flex flex-col gap-5" data-testid="forgot-password-sent">
          <div className="flex flex-col items-center gap-3 text-center">
            <MailCheck size={44} strokeWidth={1.75} aria-hidden="true" className="text-success" />
            <h2 className="text-lg font-bold text-ink">Check your email</h2>
            <p className="text-body text-ink-soft">
              If <span className="font-semibold text-ink">{sentTo}</span> belongs to a technician
              account, a link to set a new password is on its way. It works once, for 24 hours. Not
              there in a few minutes? Check spam, or ask your admin to change your password.
            </p>
          </div>
          {devLink ? (
            <div
              className="flex flex-col gap-2 rounded-card border border-dashed border-warning bg-warning-soft p-3"
              data-testid="forgot-password-dev"
            >
              <p className="flex items-center gap-2 text-label font-semibold text-warning">
                <FlaskConical size={18} strokeWidth={2} aria-hidden="true" />
                Development: no email server, so the link is shown here
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  const url = new URL(devLink);
                  navigate(`${url.pathname}${url.search}`);
                }}
              >
                Open the link
              </Button>
            </div>
          ) : null}
          <Button size="lg" fullWidth onClick={toEmailSignIn}>
            Back to sign in
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-bold text-ink">Forgot your password?</h2>
            <p className="mt-0.5 text-body text-ink-soft">
              Enter the email address your admin registered for you. We will email you a link to set
              a new password.
            </p>
          </div>
          {forgot.isError && error ? (
            <Notice tone="danger" role="alert">
              {error}
            </Notice>
          ) : null}
          <TextField
            label="Email address"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            value={email}
            error={forgot.isError ? null : error}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
            data-testid="forgot-password-email"
          />
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={forgot.isPending}
            data-testid="forgot-password-submit"
          >
            Email me a link
          </Button>
        </form>
      )}
    </main>
  );
}
