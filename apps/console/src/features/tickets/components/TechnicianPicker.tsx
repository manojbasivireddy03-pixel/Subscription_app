import type { Technician } from '@fsm/contract';
import clsx from 'clsx';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState, Notice } from '@/components/ui/States';
import { useTechnicians } from '@/features/technicians/queries';
import { plural } from '@/lib/format';

export const sameCity = (a: string | null, b: string) =>
  (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/** Best first: in the job's city and online, then in the city, then the least busy elsewhere. */
function rank(city: string) {
  return (t: Technician) =>
    (sameCity(t.city, city) ? 0 : 2) + (t.isOnline ? 0 : 1) + t.openTickets / 1000;
}

/**
 * Choose the technician for a job. Each row says what an admin needs to decide: where they
 * are based, whether they are online, how many open jobs they carry and how many devices
 * they hold. `excludeId` hides someone who already has the job.
 */
export function TechnicianPicker({
  city,
  value,
  onChange,
  excludeId,
  error,
}: {
  city: string;
  value: string;
  onChange: (technicianId: string) => void;
  excludeId?: string | null;
  error?: string;
}) {
  const technicians = useTechnicians();
  const [q, setQ] = useState('');

  const sorted = useMemo(() => {
    const score = rank(city);
    const needle = q.trim().toLowerCase();
    return (technicians.data ?? [])
      .filter((t) => t.id !== excludeId)
      .filter(
        (t) =>
          !needle ||
          t.name.toLowerCase().includes(needle) ||
          (t.city ?? '').toLowerCase().includes(needle),
      )
      .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
  }, [technicians.data, city, q, excludeId]);

  const chosen = technicians.data?.find((t) => t.id === value);

  if (technicians.isPending) {
    return (
      <div className="space-y-2" role="status" aria-label="Loading technicians">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (technicians.isError) {
    return (
      <ErrorState
        error={technicians.error}
        title="Could not load technicians"
        onRetry={() => void technicians.refetch()}
        className="py-4"
      />
    );
  }
  if ((technicians.data ?? []).length === 0) {
    return (
      <Notice tone="warning">
        There are no technicians on the roster yet. Add one on the Technicians page first.
      </Notice>
    );
  }

  return (
    <div className="space-y-2.5" data-testid="technician-picker">
      <label className="relative block">
        <span className="sr-only">Search technicians</span>
        <Search
          size={16}
          strokeWidth={2}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Search by name or city"
          className="h-10 w-full rounded-control border border-line bg-card pr-3 pl-9 text-sm text-ink placeholder:text-faint focus:border-brand-500 focus:outline-none"
          data-testid="technician-search"
        />
      </label>
      <div
        role="radiogroup"
        aria-label="Technician"
        aria-invalid={error ? true : undefined}
        className={clsx(
          'max-h-72 divide-y divide-line overflow-y-auto rounded-control border',
          error ? 'border-danger' : 'border-line',
        )}
      >
        {sorted.length === 0 ? (
          <p className="px-4 py-5 text-center text-sm text-muted">No technician matches.</p>
        ) : (
          sorted.map((t) => {
            const local = sameCity(t.city, city);
            return (
              <label
                key={t.id}
                className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-surface has-[:checked]:bg-brand-50"
                data-testid={`pick-technician-${t.id}`}
              >
                <input
                  type="radio"
                  name="technicianId"
                  value={t.id}
                  checked={value === t.id}
                  onChange={() => onChange(t.id)}
                  className="size-4 shrink-0 accent-brand-600"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-ink">{t.name}</span>
                    <span
                      className={clsx(
                        'inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold',
                        t.isOnline ? 'text-success' : 'text-muted',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={clsx(
                          'size-1.5 rounded-full',
                          t.isOnline ? 'bg-success' : 'bg-faint',
                        )}
                      />
                      {t.isOnline ? 'Online' : 'Offline'}
                    </span>
                  </span>
                  <span className="block truncate text-[13px] text-muted">
                    <span className={local ? 'font-semibold text-ink-soft' : undefined}>
                      {t.city ?? 'No city'}
                    </span>
                    {' · '}
                    {plural(t.openTickets, 'open job')}
                    {' · '}
                    {plural(t.devicesHeld, 'device')} in hand
                  </span>
                </span>
              </label>
            );
          })
        )}
      </div>
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-danger">
          {error}
        </p>
      ) : null}
      {chosen && !sameCity(chosen.city, city) ? (
        <Notice tone="warning">
          {chosen.name} is based in {chosen.city ?? 'another city'}, not {city}. Offer it only if
          they have agreed to travel.
        </Notice>
      ) : null}
      {chosen && chosen.devicesHeld === 0 ? (
        <Notice tone="warning">
          {chosen.name} holds no devices right now. Issue stock to them from Inventory before the
          visit.
        </Notice>
      ) : null}
    </div>
  );
}
