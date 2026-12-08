import { Plan, PLAN_LABEL, TicketStatus, TicketType, ticketTypeLabel } from '@fsm/contract';
import { Search, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { useTechnicians } from '@/features/technicians/queries';
import { TICKET_STATUS_NAME } from '@/lib/labels';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import type { SortDirection, TicketFilters } from '../lib/filters';

/** Text input that reports its value once typing pauses, and follows outside changes. */
function useDebouncedField(value: string, onCommit: (value: string) => void) {
  const [draft, setDraft] = useState(value);
  const [committed, setCommitted] = useState(value);
  const debounced = useDebouncedValue(draft, 300);

  // The URL changed from outside (dashboard link, clear filters): follow it.
  if (value !== committed) {
    setCommitted(value);
    setDraft(value);
  }
  useEffect(() => {
    if (debounced !== committed && debounced === draft) {
      setCommitted(debounced);
      onCommit(debounced);
    }
  }, [debounced, committed, draft, onCommit]);

  return [draft, setDraft] as const;
}

export function TicketFiltersBar({
  filters,
  active,
  onChange,
  onClear,
}: {
  filters: TicketFilters;
  active: boolean;
  onChange: (patch: Partial<TicketFilters>) => void;
  onClear: () => void;
}) {
  const [q, setQ] = useDebouncedField(filters.q, (value) => onChange({ q: value }));
  const [city, setCity] = useDebouncedField(filters.city, (value) => onChange({ city: value }));
  const cityListId = useId();
  // City suggestions come from where technicians are based; any city can still be typed.
  const technicians = useTechnicians();
  const cities = [
    ...new Set((technicians.data ?? []).flatMap((t) => (t.city ? [t.city] : []))),
  ].sort();

  return (
    <div className="flex flex-wrap items-end gap-2.5" role="search" aria-label="Filter tickets">
      <TextField
        label="Search tickets"
        hideLabel
        type="search"
        placeholder="Vehicle, ticket ID or fleet owner"
        value={q}
        onChange={(event) => setQ(event.target.value)}
        leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
        wrapperClassName="min-w-56 flex-1 basis-56 max-w-80"
        data-testid="tickets-search"
      />
      <SelectField
        label="Status"
        hideLabel
        value={filters.status ?? ''}
        onChange={(event) => onChange({ status: TicketStatus.safeParse(event.target.value).data })}
        wrapperClassName="w-36"
        data-testid="filter-status"
      >
        <option value="">All statuses</option>
        {TicketStatus.options.map((status) => (
          <option key={status} value={status}>
            {TICKET_STATUS_NAME[status]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Job type"
        hideLabel
        value={filters.type ?? ''}
        onChange={(event) => onChange({ type: TicketType.safeParse(event.target.value).data })}
        wrapperClassName="w-36"
        data-testid="filter-type"
      >
        <option value="">All job types</option>
        {TicketType.options.map((type) => (
          <option key={type} value={type}>
            {ticketTypeLabel(type)}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Plan"
        hideLabel
        value={filters.plan ?? ''}
        onChange={(event) => onChange({ plan: Plan.safeParse(event.target.value).data })}
        wrapperClassName="w-36"
        data-testid="filter-plan"
      >
        <option value="">All plans</option>
        {Plan.options.map((plan) => (
          <option key={plan} value={plan}>
            {PLAN_LABEL[plan]}
          </option>
        ))}
      </SelectField>
      <TextField
        label="City"
        hideLabel
        placeholder="Any city"
        value={city}
        onChange={(event) => setCity(event.target.value)}
        list={cityListId}
        wrapperClassName="w-32"
        data-testid="filter-city"
      />
      <datalist id={cityListId}>
        {cities.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {active ? (
        <Button
          variant="ghost"
          aria-label="Clear filters"
          onClick={onClear}
          icon={<X size={16} strokeWidth={2} aria-hidden="true" />}
          data-testid="filters-clear"
        >
          Clear
        </Button>
      ) : null}
      <SelectField
        label="Sort order"
        hideLabel
        value={filters.sort}
        onChange={(event) => onChange({ sort: event.target.value as SortDirection })}
        wrapperClassName="ml-auto w-36"
        data-testid="tickets-sort"
      >
        <option value="desc">Newest first</option>
        <option value="asc">Oldest first</option>
      </SelectField>
    </div>
  );
}
