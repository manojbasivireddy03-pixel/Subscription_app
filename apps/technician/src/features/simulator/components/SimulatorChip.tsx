import type { TicketDetail } from '@fsm/contract';
import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import { useAppConfig } from '@/app/queries';
import { SimulatorSheet } from './SimulatorSheet';

/**
 * Demo only: a floating chip above the pinned action that opens the device simulator.
 * Rendered only when the API lets technicians use the simulator (`simulatorControls: all`),
 * and then only for the tracker of this ticket; otherwise nothing at all.
 */
export function SimulatorChip({ ticket }: { ticket: TicketDetail }) {
  const config = useAppConfig();
  const [open, setOpen] = useState(false);
  if (config.data?.simulatorControls !== 'all') return null;

  return (
    <>
      <button
        type="button"
        data-testid="simulator-chip"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="absolute -top-14 right-3 flex min-h-12 items-center"
      >
        <span className="flex h-10 items-center gap-1.5 rounded-full border border-dashed border-warning bg-warning-soft pr-3.5 pl-3 text-label font-bold text-warning shadow-raised">
          <FlaskConical size={18} strokeWidth={2} aria-hidden="true" />
          Simulator
        </span>
      </button>
      <SimulatorSheet open={open} ticket={ticket} onClose={() => setOpen(false)} />
    </>
  );
}
