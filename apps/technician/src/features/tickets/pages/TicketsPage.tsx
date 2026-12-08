import { Plan, TicketType, type MyTicketsQuery } from '@fsm/contract';
import clsx from 'clsx';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ClipboardCheck,
  ClipboardList,
  Search,
  SearchX,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';
import { AvailableJobsStrip } from '@/features/offers/components/AvailableJobsStrip';
import { plural } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import { FilterSheet, type TicketFilters } from '../components/FilterSheet';
import { TicketCard, TicketCardSkeleton } from '../components/TicketCard';
import { rememberTicketListSearch } from '../listState';
import { useMyTickets } from '../queries';

type Bucket = 'open' | 'closed';
type Sort = 'asc' | 'desc';

const BUCKET_TABS = [
  { value: 'open', label: 'Open tickets', testId: 'tab-open' },
  { value: 'closed', label: 'Closed tickets', testId: 'tab-closed' },
] as const;

/**
 * The list's state lives in the URL (?bucket=closed&sort=desc&q=TN04...), so coming
 * back from a ticket restores exactly what the technician was looking at.
 */
function useTicketListState() {
  const [params, setParams] = useSearchParams();
  const bucket: Bucket = params.get('bucket') === 'closed' ? 'closed' : 'open';
  const sort: Sort = params.get('sort') === 'desc' ? 'desc' : 'asc';
  const type = TicketType.safeParse(params.get('type'));
  const plan = Plan.safeParse(params.get('plan'));
  const q = params.get('q') ?? '';

  const update = (changes: Record<string, string | null>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  return {
    bucket,
    sort,
    q,
    filters: {
      type: type.success ? type.data : null,
      plan: plan.success ? plan.data : null,
    } satisfies TicketFilters,
    update,
  };
}

export function TicketsPage() {
  const { bucket, sort, q, filters, update } = useTicketListState();
  const [search, setSearch] = useState(q);
  const debouncedSearch = useDebouncedValue(search.trim(), 350);
  const [filterOpen, setFilterOpen] = useState(false);
  const { search: locationSearch } = useLocation();

  useEffect(() => rememberTicketListSearch(locationSearch), [locationSearch]);

  // Push the debounced text into the URL. `update` and `q` change identity or value on
  // every render, so they are read through a ref: only the debounced text is a trigger.
  const latest = useRef({ q, update });
  useEffect(() => {
    latest.current = { q, update };
  });
  useEffect(() => {
    if (debouncedSearch !== latest.current.q) latest.current.update({ q: debouncedSearch });
  }, [debouncedSearch]);

  const query: MyTicketsQuery = {
    bucket,
    sort,
    ...(q ? { q } : {}),
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.plan ? { plan: filters.plan } : {}),
  };
  const tickets = useMyTickets(query);
  const activeFilters = (filters.type ? 1 : 0) + (filters.plan ? 1 : 0);
  const narrowed = q !== '' || activeFilters > 0;

  const clearAll = () => {
    setSearch('');
    update({ q: null, type: null, plan: null });
  };

  return (
    <div className="flex flex-1 flex-col" data-testid="tickets-page">
      <h1 className="sr-only">My tickets</h1>
      <AvailableJobsStrip />

      <div className="flex items-center gap-2 px-4 pt-4">
        <div className="relative min-w-0 flex-1">
          <Search
            size={20}
            strokeWidth={2}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            enterKeyHint="search"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Search by vehicle registration number"
            placeholder="Search by vehicle number"
            data-testid="ticket-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="id-text min-h-12 w-full rounded-control border border-line bg-card pr-11 pl-11 text-base text-ink placeholder:tracking-normal placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
          />
          {search !== '' && (
            <button
              type="button"
              aria-label="Clear search"
              data-testid="ticket-search-clear"
              onClick={() => setSearch('')}
              className="absolute top-0 right-0 flex size-12 items-center justify-center rounded-full text-muted"
            >
              <X size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="button"
          data-testid="ticket-filter"
          aria-label={
            activeFilters > 0 ? `Filters, ${plural(activeFilters, 'filter')} on` : 'Filters'
          }
          onClick={() => setFilterOpen(true)}
          className={clsx(
            'relative flex size-12 shrink-0 items-center justify-center rounded-control border',
            activeFilters > 0
              ? 'border-brand-600 bg-brand-50 text-brand-700'
              : 'border-line bg-card text-ink',
          )}
        >
          <SlidersHorizontal size={20} strokeWidth={2} aria-hidden="true" />
          {activeFilters > 0 && (
            <span
              aria-hidden="true"
              className="id-text absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white"
            >
              {activeFilters}
            </span>
          )}
        </button>
      </div>

      <div className="mt-2 px-4">
        <Tabs
          label="Ticket status"
          items={BUCKET_TABS}
          value={bucket}
          onChange={(value) => update({ bucket: value === 'open' ? null : value })}
        />
      </div>

      <div className="flex min-h-12 items-center justify-between gap-3 pr-2 pl-5">
        <p
          className="text-label font-semibold text-muted"
          aria-live="polite"
          data-testid="ticket-count"
        >
          {tickets.data ? plural(tickets.data.total, 'result') : ' '}
        </p>
        <button
          type="button"
          data-testid="ticket-sort"
          data-sort={sort}
          aria-label={`Sorted by due date, ${sort === 'asc' ? 'earliest' : 'latest'} first. Tap to reverse`}
          onClick={() => update({ sort: sort === 'asc' ? 'desc' : null })}
          className="flex min-h-12 items-center gap-1.5 rounded-control px-3 text-label font-semibold text-ink-soft active:bg-sunken"
        >
          Due date
          {sort === 'asc' ? (
            <ArrowUpNarrowWide size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <ArrowDownWideNarrow size={18} strokeWidth={2} aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="flex flex-1 flex-col px-4 pb-6">
        {tickets.isPending ? (
          <div role="status" aria-label="Loading tickets" className="flex flex-col gap-3">
            <TicketCardSkeleton />
            <TicketCardSkeleton />
            <TicketCardSkeleton />
          </div>
        ) : tickets.isError ? (
          <ErrorState
            error={tickets.error}
            what="your tickets"
            onRetry={() => void tickets.refetch()}
            retrying={tickets.isFetching}
          />
        ) : tickets.data.items.length === 0 ? (
          narrowed ? (
            <EmptyState
              testId="tickets-empty"
              icon={<SearchX size={24} strokeWidth={2} />}
              text="No tickets match your search or filters."
              action={
                <Button variant="secondary" onClick={clearAll} data-testid="tickets-clear-filters">
                  Clear search and filters
                </Button>
              }
            />
          ) : bucket === 'open' ? (
            <EmptyState
              testId="tickets-empty"
              icon={<ClipboardList size={24} strokeWidth={2} />}
              text="No open tickets. Jobs you accept will appear here."
            />
          ) : (
            <EmptyState
              testId="tickets-empty"
              icon={<ClipboardCheck size={24} strokeWidth={2} />}
              text="No closed tickets yet."
            />
          )
        ) : (
          <ul
            className={clsx(
              'flex flex-col gap-3 transition-opacity',
              tickets.isPlaceholderData && 'opacity-60',
            )}
            data-testid="ticket-list"
          >
            {tickets.data.items.map((ticket) => (
              <li key={ticket.id}>
                <TicketCard ticket={ticket} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <FilterSheet
        open={filterOpen}
        value={filters}
        onClose={() => setFilterOpen(false)}
        onApply={(next) => {
          update({ type: next.type, plan: next.plan });
          setFilterOpen(false);
        }}
      />
    </div>
  );
}
