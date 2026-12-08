import { brand } from '@fsm/brand';
import type { MyStats } from '@fsm/contract';
import { LogOut, Mail, MapPin } from 'lucide-react';
import { useState } from 'react';
import { useAppConfig } from '@/app/queries';
import { Button, ButtonLink } from '@/components/ui/Button';
import { CallLink } from '@/components/ui/CallLink';
import { Card, SectionLabel } from '@/components/ui/Card';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { SwitchRow } from '@/components/ui/Toggles';
import { toast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/errors';
import { formatPhone } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useMe, useMyStats, useSetAvailability } from '../queries';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
  ).toUpperCase();
}

const COUNTERS: Array<{ key: keyof MyStats; label: string; testId: string }> = [
  { key: 'open', label: 'Open', testId: 'stat-open' },
  { key: 'inReview', label: 'In review', testId: 'stat-in-review' },
  { key: 'rework', label: 'Rework', testId: 'stat-rework' },
  { key: 'closedThisMonth', label: 'Closed this month', testId: 'stat-closed-month' },
];

function Counters() {
  const stats = useMyStats();
  if (stats.isError) {
    return (
      <Card role="alert" className="flex items-center justify-between gap-3">
        <p className="text-body text-ink-soft">We could not load your numbers.</p>
        <Button variant="secondary" onClick={() => void stats.refetch()} loading={stats.isFetching}>
          Try again
        </Button>
      </Card>
    );
  }
  return (
    <dl className="grid grid-cols-2 gap-3" data-testid="account-stats">
      {COUNTERS.map(({ key, label, testId }) => (
        <Card key={key} className="flex flex-col-reverse gap-0.5">
          <dt className="text-label text-muted">{label}</dt>
          <dd className="id-text text-3xl font-extrabold text-ink" data-testid={testId}>
            {stats.data ? stats.data[key] : <Skeleton className="my-1 h-7 w-10" />}
          </dd>
        </Card>
      ))}
    </dl>
  );
}

export function AccountPage() {
  const me = useMe();
  const config = useAppConfig();
  const availability = useSetAvailability();
  const signOut = useSession((state) => state.signOut);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const user = me.data;

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 pb-8" data-testid="account-page">
      <h1 className="sr-only">Account</h1>

      <Card className="flex items-center gap-4" data-testid="account-profile">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xl font-extrabold text-brand-800"
        >
          {user ? initials(user.name) : ''}
        </span>
        <div className="min-w-0 flex-1">
          {user ? (
            <>
              <p className="truncate text-lg font-bold text-ink" data-testid="account-name">
                {user.name}
              </p>
              <p className="id-text text-body text-ink-soft" data-testid="account-phone">
                {user.phone ? formatPhone(user.phone) : 'No phone on record'}
              </p>
              <p
                className="flex items-center gap-1 text-label text-muted"
                data-testid="account-city"
              >
                <MapPin size={14} strokeWidth={2} aria-hidden="true" />
                {user.city ?? 'No city on record'}
              </p>
            </>
          ) : (
            <div role="status" aria-label="Loading profile" className="flex flex-col gap-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-32" />
            </div>
          )}
        </div>
      </Card>

      <Card className="py-2.5">
        <SwitchRow
          label="Available for jobs"
          description={
            user?.isOnline
              ? 'New job offers in your city reach this phone'
              : 'You will not receive new job offers'
          }
          checked={user?.isOnline ?? false}
          disabled={!user || availability.isPending}
          testId="availability-toggle"
          onChange={(isOnline) =>
            availability.mutate(isOnline, {
              onError: (error) =>
                toast.error(errorMessage(error, 'Your availability was not changed. Try again.')),
            })
          }
        />
      </Card>

      <section className="flex flex-col gap-2">
        <SectionLabel>My tickets</SectionLabel>
        <Counters />
      </section>

      <section className="flex flex-col gap-2">
        <SectionLabel>Support</SectionLabel>
        <Card className="flex flex-col gap-2.5">
          <CallLink
            phone={brand.supportPhone}
            ariaLabel={`Call ${brand.name} support`}
            testId="account-call-support"
            fullWidth
          >
            Call us
          </CallLink>
          <ButtonLink
            href={`mailto:${brand.supportEmail}`}
            fullWidth
            data-testid="account-email-support"
            icon={<Mail size={18} strokeWidth={2} aria-hidden="true" />}
          >
            {brand.supportEmail}
          </ButtonLink>
        </Card>
      </section>

      <Button
        variant="danger"
        size="lg"
        fullWidth
        data-testid="sign-out"
        onClick={() => setConfirmingSignOut(true)}
        icon={<LogOut size={20} strokeWidth={2} aria-hidden="true" />}
      >
        Sign out
      </Button>

      <p className="text-center text-label text-muted" data-testid="app-version">
        {brand.technicianAppName} · version {__APP_VERSION__}
        {config.data?.version ? ` · server ${config.data.version}` : ''}
      </p>

      <Sheet
        open={confirmingSignOut}
        onClose={() => setConfirmingSignOut(false)}
        title="Sign out?"
        testId="sign-out-sheet"
        footer={
          <div className="flex gap-3">
            <Button
              variant="secondary"
              size="lg"
              className="flex-1"
              onClick={() => setConfirmingSignOut(false)}
            >
              Stay signed in
            </Button>
            <Button
              variant="danger"
              size="lg"
              className="flex-1"
              data-testid="sign-out-confirm"
              onClick={signOut}
            >
              Sign out
            </Button>
          </div>
        }
      >
        <p className="text-body text-ink-soft">
          You will stop receiving job offers on this phone until you sign in again. Steps you have
          already saved stay saved.
        </p>
      </Sheet>
    </div>
  );
}
