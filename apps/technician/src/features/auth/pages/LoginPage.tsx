import { brand, telHref } from '@fsm/brand';
import logoUrl from '@fsm/brand/logo-on-light.png';
import { Phone as PhoneSchema } from '@fsm/contract';
import { FlaskConical } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAppConfig } from '@/app/queries';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Tabs } from '@/components/ui/Tabs';
import { errorMessage, isApiError } from '@/lib/errors';
import { formatPhone } from '@/lib/format';
import { paths } from '@/lib/paths';
import { useSession } from '@/lib/session';
import { EmailSignIn } from '../components/EmailSignIn';
import { OTP_LENGTH, OtpField } from '../components/OtpField';
import { useRequestOtp, useVerifyOtp } from '../queries';

/** The API sends one code per phone every 30 seconds; the button counts that down. */
const RESEND_AFTER_SECONDS = 30;

/**
 * Refusals on this screen that carry their own instructions: how long to wait before the
 * next code, or that the number is locked after too many wrong codes. The API words those
 * for the technician, so they are shown as they are.
 */
function loginError(error: unknown, fallback: string): string {
  const worded = isApiError(error, 'RATE_LIMITED') || isApiError(error, 'INVALID_OTP');
  return worded && error.message.trim() ? error.message : errorMessage(error, fallback);
}

/** Where to go after signing in: back to the screen that bounced us here, if any. */
function useReturnTo(): string {
  const location = useLocation();
  const from = (location.state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && from !== paths.login
    ? from
    : paths.tickets;
}

export function LoginPage() {
  const token = useSession((state) => state.token);
  const signIn = useSession((state) => state.signIn);
  const navigate = useNavigate();
  const returnTo = useReturnTo();

  const config = useAppConfig();
  const requestOtp = useRequestOtp();
  const verifyOtp = useVerifyOtp();

  const location = useLocation();
  const [method, setMethod] = useState<'phone' | 'email'>(() =>
    (location.state as { method?: unknown } | null)?.method === 'email' ? 'email' : 'phone',
  );
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  /** Set once a code has been sent: the normalised phone we sent it to. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  if (token) return <Navigate to={returnTo} replace />;

  const sendCode = (rawPhone: string) => {
    const parsed = PhoneSchema.safeParse(rawPhone);
    if (!parsed.success) {
      setPhoneError(parsed.error.issues[0]?.message ?? 'Enter a valid 10-digit mobile number');
      return;
    }
    setPhoneError(null);
    setCodeError(null);
    // A resend is asked for from the code screen, so that is where its refusal belongs.
    const showError = sentTo === null ? setPhoneError : setCodeError;
    requestOtp.mutate(parsed.data, {
      onSuccess: (result) => {
        setSentTo(parsed.data);
        setDevCode(result.devCode ?? null);
        setCode('');
        setResendIn(RESEND_AFTER_SECONDS);
      },
      onError: (error) => showError(loginError(error, 'We could not send the code.')),
    });
  };

  const verify = (digits: string) => {
    if (!sentTo || verifyOtp.isPending) return;
    setCodeError(null);
    verifyOtp.mutate(
      { phone: sentTo, code: digits },
      {
        onSuccess: (session) => {
          if (session.user.role !== 'TECHNICIAN') {
            setCodeError('This app is for technicians. Staff sign in to the console instead.');
            return;
          }
          signIn(session);
          navigate(returnTo, { replace: true });
        },
        onError: (error) => {
          setCode('');
          setCodeError(loginError(error, 'We could not check the code.'));
        },
      },
    );
  };

  const onPhoneSubmit = (event: FormEvent) => {
    event.preventDefault();
    sendCode(phoneInput);
  };

  const onCodeSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length === OTP_LENGTH) verify(code);
    else setCodeError('Enter all 6 digits of the code.');
  };

  return (
    <main className="flex flex-1 flex-col px-5 pt-safe pb-safe" data-testid="login-page">
      <div className="flex flex-col items-center pt-14 pb-9 text-center">
        <img src={logoUrl} alt={brand.name} className="h-12 w-auto" />
        <h1 className="sr-only">{brand.name}</h1>
        <p className="mt-1 text-body text-muted">{brand.tagline}</p>
      </div>

      {sentTo === null ? (
        <div className="mb-6">
          <Tabs
            label="How to sign in"
            value={method}
            onChange={setMethod}
            items={[
              { value: 'phone', label: 'Phone code', testId: 'login-method-phone' },
              { value: 'email', label: 'Email & password', testId: 'login-method-email' },
            ]}
          />
        </div>
      ) : null}

      {sentTo === null && method === 'email' ? (
        <EmailSignIn onSignedIn={() => navigate(returnTo, { replace: true })} />
      ) : sentTo === null ? (
        <form onSubmit={onPhoneSubmit} noValidate className="flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-bold text-ink">Sign in</h2>
            <p className="mt-0.5 text-body text-ink-soft">
              Enter your registered mobile number. We will text you a code.
            </p>
          </div>
          <TextField
            label="Mobile number"
            data-testid="login-phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            autoFocus
            maxLength={14}
            placeholder="98765 43210"
            value={phoneInput}
            error={phoneError}
            className="id-text text-lg font-semibold"
            leading={<span className="id-text text-lg font-semibold">{brand.dialPrefix}</span>}
            onChange={(event) => {
              setPhoneInput(event.target.value.replace(/[^\d+\s-]/g, ''));
              setPhoneError(null);
            }}
          />
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={requestOtp.isPending}
            data-testid="login-send-otp"
          >
            Send code
          </Button>
        </form>
      ) : (
        <form onSubmit={onCodeSubmit} noValidate className="flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-bold text-ink">Enter the code</h2>
            {/* The same words for every number: the app is never told whether one is registered. */}
            <p className="mt-0.5 text-body text-ink-soft" data-testid="login-code-hint">
              If this number is registered you will receive a code by text message at{' '}
              <span className="id-text font-semibold text-ink" data-testid="login-sent-to">
                {formatPhone(sentTo)}
              </span>
              . No code after a minute? Check the number, or ask your admin to add you.
            </p>
          </div>

          <OtpField
            value={code}
            onChange={(digits) => {
              setCode(digits);
              setCodeError(null);
            }}
            onComplete={verify}
            disabled={verifyOtp.isPending}
            error={codeError}
          />

          {config.data?.otpDevMode && !devCode && (
            // Development servers hand the code back for a registered technician. None came.
            <div
              data-testid="login-dev-no-code"
              className="flex items-center gap-3 rounded-card border border-dashed border-warning bg-warning-soft p-3"
            >
              <FlaskConical
                size={20}
                strokeWidth={2}
                aria-hidden="true"
                className="shrink-0 text-warning"
              />
              <div className="min-w-0 flex-1">
                <p className="text-label font-semibold text-warning">Development OTP</p>
                <p className="text-body text-ink">
                  No code was issued, so this number is not a registered technician on this server.
                </p>
              </div>
            </div>
          )}

          {devCode && (
            <div
              data-testid="login-dev-hint"
              className="flex items-center gap-3 rounded-card border border-dashed border-warning bg-warning-soft p-3"
            >
              <FlaskConical
                size={20}
                strokeWidth={2}
                aria-hidden="true"
                className="shrink-0 text-warning"
              />
              <div className="min-w-0 flex-1">
                <p className="text-label font-semibold text-warning">Development OTP</p>
                <p className="id-text text-lg font-bold text-ink" data-testid="login-dev-code">
                  {devCode}
                </p>
              </div>
              <Button
                variant="secondary"
                data-testid="login-dev-fill"
                disabled={verifyOtp.isPending}
                onClick={() => {
                  setCode(devCode);
                  verify(devCode);
                }}
              >
                Use code
              </Button>
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={verifyOtp.isPending}
            data-testid="login-verify"
          >
            Verify and sign in
          </Button>

          <div className="flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              data-testid="login-change-number"
              onClick={() => {
                setSentTo(null);
                setDevCode(null);
                setCode('');
                setCodeError(null);
              }}
            >
              Change number
            </Button>
            <Button
              variant="ghost"
              data-testid="login-resend"
              disabled={resendIn > 0}
              loading={requestOtp.isPending}
              onClick={() => sendCode(sentTo)}
            >
              {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
            </Button>
          </div>
        </form>
      )}

      <p className="mt-auto pt-10 text-center text-label text-muted">
        Trouble signing in? Call{' '}
        <a
          href={telHref(brand.supportPhone)}
          // Padded (and pulled back by the same margin) so the tap target is 44 px tall.
          className="-my-3.5 inline-block py-3.5 font-semibold text-brand-700 underline underline-offset-2"
        >
          {brand.name} support
        </a>
      </p>
    </main>
  );
}
