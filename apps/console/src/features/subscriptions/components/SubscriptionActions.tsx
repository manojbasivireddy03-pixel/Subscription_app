import { formatDate, type Subscription } from '@fsm/contract';
import clsx from 'clsx';
import { CalendarPlus, Infinity as InfinityIcon } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextAreaField, TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { addDaysTo, plural, todayDateOnly } from '@/lib/format';
import { useCancelSubscription, useExtendSubscription, useMakeLifetime } from '../queries';

/** Who and what the action is about, shown at the top of each dialog. */
function Subject({ subscription }: { subscription: Subscription }) {
  return (
    <div className="rounded-card border border-line bg-surface px-4 py-3">
      <p className="font-semibold text-ink">{subscription.customerName}</p>
      <p className="text-[13px] text-muted">
        {subscription.planName}
        {subscription.vehicleNumber ? ` · ${subscription.vehicleNumber}` : ''}
        {' · '}
        {subscription.endsOn
          ? `${subscription.status === 'EXPIRED' ? 'ended' : 'ends'} ${formatDate(subscription.endsOn)}`
          : 'lifetime'}
      </p>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] font-semibold tracking-wide text-muted uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-ink">{children}</dd>
    </div>
  );
}

const PRESETS = [
  { days: 30, label: '1 month' },
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' },
];

/** Add days to the end date. An expired subscription restarts from today. */
export function ExtendDialog({
  subscription,
  onClose,
}: {
  subscription: Subscription;
  onClose: () => void;
}) {
  const extend = useExtendSubscription();
  const [days, setDays] = useState('30');
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState<string>();

  const today = todayDateOnly();
  const yesterday = addDaysTo(today, -1);
  const endsOn = subscription.endsOn ?? today;
  const from = endsOn < yesterday ? yesterday : endsOn;
  const count = Number(days);
  const valid = Number.isInteger(count) && count >= 1 && count <= 3650;
  const newEnd = valid ? addDaysTo(from, count) : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid) {
      setError('Enter between 1 and 3650 days');
      return;
    }
    extend.mutate(
      { id: subscription.id, body: { days: count } },
      {
        onSuccess: (saved) => {
          toast.success(
            `${saved.customerName} is covered until ${saved.endsOn ? formatDate(saved.endsOn) : 'forever'}.`,
          );
          onClose();
        },
        onError: (failure) => setError(serverFieldErrors(failure).days),
      },
    );
  };

  return (
    <Dialog
      title="Extend subscription"
      description="Add days of cover after the current end date. Nothing is charged here; record any payment as a new purchase or on the sale."
      onClose={onClose}
      onSubmit={submit}
      size="md"
      testId="extend-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={extend.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={extend.isPending}
            icon={<CalendarPlus size={16} strokeWidth={2} aria-hidden="true" />}
            data-testid="extend-submit"
          >
            {valid ? `Add ${plural(count, 'day')}` : 'Extend'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Subject subscription={subscription} />
        {extend.isError && !error ? (
          <Notice tone="danger" role="alert">
            {errorMessage(extend.error)}
          </Notice>
        ) : null}

        <fieldset>
          <legend className="mb-2 text-[13px] font-semibold text-ink-soft">How much longer?</legend>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((preset) => {
              const selected = !custom && days === String(preset.days);
              return (
                <button
                  key={preset.days}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setCustom(false);
                    setDays(String(preset.days));
                    setError(undefined);
                  }}
                  data-testid={`extend-preset-${preset.days}`}
                  className={clsx(
                    'h-9 rounded-full border px-4 text-[13px] font-semibold transition-colors',
                    selected
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-line bg-card text-ink-soft hover:text-ink',
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={custom}
              onClick={() => setCustom(true)}
              data-testid="extend-custom"
              className={clsx(
                'h-9 rounded-full border px-4 text-[13px] font-semibold transition-colors',
                custom
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-line bg-card text-ink-soft hover:text-ink',
              )}
            >
              Other
            </button>
          </div>
        </fieldset>

        {custom ? (
          <TextField
            label="Number of days"
            name="days"
            type="number"
            inputMode="numeric"
            min={1}
            max={3650}
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
              setError(undefined);
            }}
            error={error}
            hint="Up to 3650 days (10 years) at a time."
            codeLike
            data-autofocus
            wrapperClassName="max-w-48"
            data-testid="extend-days"
          />
        ) : error ? (
          <Notice tone="danger">{error}</Notice>
        ) : null}

        <dl className="grid grid-cols-2 gap-4 rounded-card border border-brand-600/30 bg-brand-50 px-4 py-3">
          <Fact label={subscription.status === 'EXPIRED' ? 'Ended on' : 'Ends now'}>
            {subscription.endsOn ? formatDate(subscription.endsOn) : '—'}
          </Fact>
          <Fact label="New last day">
            <span className="text-brand-600">{newEnd ? formatDate(newEnd) : '—'}</span>
          </Fact>
        </dl>
        {subscription.status === 'EXPIRED' ? (
          <p className="text-[13px] text-muted">
            This subscription has already ended, so the days count from today and none are lost to
            the gap.
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Remove the end date for good. */
export function LifetimeDialog({
  subscription,
  onClose,
}: {
  subscription: Subscription;
  onClose: () => void;
}) {
  const lifetime = useMakeLifetime();
  return (
    <Dialog
      title="Convert to lifetime?"
      description="The subscription will never expire and will drop out of renewal follow-ups. You can still cancel it later."
      onClose={onClose}
      size="md"
      testId="lifetime-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={lifetime.isPending}>
            Keep end date
          </Button>
          <Button
            variant="primary"
            loading={lifetime.isPending}
            icon={<InfinityIcon size={16} strokeWidth={2} aria-hidden="true" />}
            onClick={() =>
              lifetime.mutate(subscription.id, {
                onSuccess: (saved) => {
                  toast.success(`${saved.customerName} now has ${saved.planName} for life.`);
                  onClose();
                },
              })
            }
            data-testid="lifetime-submit"
          >
            Convert to lifetime
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Subject subscription={subscription} />
        {lifetime.isError ? (
          <Notice tone="danger" role="alert">
            {errorMessage(lifetime.error)}
          </Notice>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Stop the subscription now, with a reason kept on record. */
export function CancelDialog({
  subscription,
  onClose,
}: {
  subscription: Subscription;
  onClose: () => void;
}) {
  const cancel = useCancelSubscription();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError('Say why it is being cancelled');
      return;
    }
    cancel.mutate(
      { id: subscription.id, body: { reason: reason.trim() } },
      {
        onSuccess: (saved) => {
          toast.success(`${saved.planName} for ${saved.customerName} is cancelled.`);
          onClose();
        },
        onError: (failure) => setError(serverFieldErrors(failure).reason),
      },
    );
  };

  return (
    <Dialog
      title="Cancel subscription?"
      description="Cover stops today and cannot be restarted. To give the customer the plan again, record a new purchase."
      onClose={onClose}
      onSubmit={submit}
      size="md"
      testId="cancel-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={cancel.isPending}>
            Keep subscription
          </Button>
          <Button
            type="submit"
            variant="danger"
            loading={cancel.isPending}
            data-testid="cancel-submit"
          >
            Cancel subscription
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Subject subscription={subscription} />
        {cancel.isError && !error ? (
          <Notice tone="danger" role="alert">
            {errorMessage(cancel.error)}
          </Notice>
        ) : null}
        <TextAreaField
          label="Reason"
          name="reason"
          rows={3}
          maxLength={300}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setError(undefined);
          }}
          error={error}
          placeholder="e.g. Customer moved to another vendor"
          hint="Kept with the subscription so the team knows what happened."
          data-autofocus
          data-testid="cancel-reason"
        />
      </div>
    </Dialog>
  );
}
