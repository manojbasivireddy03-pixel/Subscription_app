import { formatDateRange, PLAN_LABEL, ticketTypeLabel } from '@fsm/contract';
import { BellRing, ChevronRight } from 'lucide-react';
import { useMyOffers } from '../queries';
import { useOfferQueue } from '../store';

/** Jobs on offer that have not been answered yet. Tapping one opens the offer sheet. */
export function AvailableJobsStrip() {
  const offers = useMyOffers().data?.items ?? [];
  const open = useOfferQueue((state) => state.open);
  if (offers.length === 0) return null;

  return (
    <section aria-labelledby="available-jobs-title" data-testid="available-jobs" className="pt-4">
      <h2
        id="available-jobs-title"
        className="flex items-center gap-2 px-4 text-body font-bold text-ink"
      >
        <BellRing size={18} strokeWidth={2} aria-hidden="true" className="text-warning" />
        Available jobs
        <span className="id-text rounded-full bg-warning-soft px-2 py-0.5 text-label font-bold text-warning">
          {offers.length}
        </span>
      </h2>
      <ul className="scrollbar-none mt-2 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1">
        {offers.map((offer) => (
          <li key={offer.id} className="w-[15.5rem] shrink-0 snap-start">
            <button
              type="button"
              data-testid={`available-job-${offer.ticketId}`}
              onClick={() => open(offer)}
              className="flex min-h-18 w-full items-center gap-2 rounded-card border border-warning/40 bg-card py-2.5 pr-2 pl-3.5 text-left shadow-card active:bg-warning-soft"
            >
              <span className="min-w-0 flex-1">
                <span className="id-text block truncate text-base font-bold text-ink">
                  {offer.vehicleNumber}
                </span>
                <span className="block truncate text-label font-medium text-ink-soft">
                  {ticketTypeLabel(offer.type)} · {PLAN_LABEL[offer.plan]}
                </span>
                <span className="block truncate text-label text-muted">
                  {formatDateRange(offer.appointmentFrom, offer.appointmentTo)}
                </span>
              </span>
              <ChevronRight
                size={20}
                strokeWidth={2}
                aria-hidden="true"
                className="shrink-0 text-muted"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
