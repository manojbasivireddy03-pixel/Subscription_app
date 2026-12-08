import type { Customer } from '@fsm/contract';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { formatPhone } from '@/lib/format';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useCustomerSearch } from '../queries';

/** Pick a customer already on file, searching by name, company, phone or email. */
export function ExistingCustomerPicker({
  selected,
  onSelect,
  error,
  noMatch = 'No customer matches. Switch to New customer to add them.',
}: {
  selected: Customer | null;
  onSelect: (customer: Customer | null) => void;
  error?: string | undefined;
  /** Shown when the search finds nobody. */
  noMatch?: string;
}) {
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const results = useCustomerSearch(q, !selected);

  if (selected) {
    return (
      <div className="col-span-2 flex items-start justify-between gap-4 rounded-card border border-brand-600 bg-brand-50 px-4 py-3">
        <div>
          <p className="font-semibold text-ink">
            {selected.name}
            {selected.companyName ? (
              <span className="font-normal text-muted"> · {selected.companyName}</span>
            ) : null}
          </p>
          <p className="code-like text-[13px] text-ink-soft">{formatPhone(selected.phone)}</p>
          <p className="text-[13px] text-muted">
            {[selected.streetAddress, selected.city, selected.state].filter(Boolean).join(', ')}
          </p>
        </div>
        <Button size="sm" onClick={() => onSelect(null)} data-testid="customer-change">
          Change
        </Button>
      </div>
    );
  }

  const items = results.data ?? [];
  return (
    <div className="col-span-2">
      <TextField
        label="Find customer"
        name="customerId"
        type="search"
        placeholder="Name, company or phone"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        error={error}
        leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
        autoComplete="off"
        data-testid="customer-search"
      />
      <ul className="mt-2 max-h-64 divide-y divide-line overflow-y-auto rounded-card border border-line">
        {results.isPending ? (
          <li className="px-4 py-3 text-sm text-muted">Searching…</li>
        ) : items.length === 0 ? (
          <li className="px-4 py-3 text-sm text-muted">{q ? noMatch : 'No customers yet.'}</li>
        ) : (
          items.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                onClick={() => onSelect(customer)}
                className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-surface"
                data-testid={`customer-option-${customer.id}`}
              >
                <span>
                  <span className="font-semibold text-ink">{customer.name}</span>
                  {customer.companyName ? (
                    <span className="text-muted"> · {customer.companyName}</span>
                  ) : null}
                  <span className="block text-[13px] text-muted">{customer.city}</span>
                </span>
                <span className="code-like text-[13px] text-ink-soft">
                  {formatPhone(customer.phone)}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
