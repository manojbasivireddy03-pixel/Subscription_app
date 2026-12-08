import { Plan, PLAN_LABEL, TicketType, ticketTypeLabel } from '@fsm/contract';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Sheet } from '@/components/ui/Sheet';

export interface TicketFilters {
  type: TicketType | null;
  plan: Plan | null;
}

interface FilterSheetProps {
  open: boolean;
  value: TicketFilters;
  onApply: (filters: TicketFilters) => void;
  onClose: () => void;
}

/** The sheet's body is its own component so its draft resets each time the sheet opens. */
function FilterForm({ value, onApply }: Pick<FilterSheetProps, 'value' | 'onApply'>) {
  const [draft, setDraft] = useState<TicketFilters>(value);
  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="text-label font-semibold text-ink-soft">Job type</legend>
        <div className="mt-1 flex flex-wrap gap-x-2">
          <Chip
            selected={draft.type === null}
            onClick={() => setDraft({ ...draft, type: null })}
            testId="filter-type-ALL"
          >
            All
          </Chip>
          {TicketType.options.map((type) => (
            <Chip
              key={type}
              selected={draft.type === type}
              onClick={() => setDraft({ ...draft, type })}
              testId={`filter-type-${type}`}
            >
              {ticketTypeLabel(type)}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-label font-semibold text-ink-soft">Device type (plan)</legend>
        <div className="mt-1 flex flex-wrap gap-x-2">
          <Chip
            selected={draft.plan === null}
            onClick={() => setDraft({ ...draft, plan: null })}
            testId="filter-plan-ALL"
          >
            All
          </Chip>
          {Plan.options.map((plan) => (
            <Chip
              key={plan}
              selected={draft.plan === plan}
              onClick={() => setDraft({ ...draft, plan })}
              testId={`filter-plan-${plan}`}
            >
              {PLAN_LABEL[plan]}
            </Chip>
          ))}
        </div>
      </fieldset>

      <div className="flex gap-3 pt-1">
        <Button
          variant="secondary"
          size="lg"
          className="flex-1"
          data-testid="filter-clear"
          onClick={() => onApply({ type: null, plan: null })}
        >
          Clear
        </Button>
        <Button
          size="lg"
          className="flex-[1.6]"
          data-testid="filter-apply"
          onClick={() => onApply(draft)}
        >
          Show tickets
        </Button>
      </div>
    </div>
  );
}

export function FilterSheet({ open, value, onApply, onClose }: FilterSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Filter tickets" testId="filter-sheet">
      <FilterForm value={value} onApply={onApply} />
    </Sheet>
  );
}
