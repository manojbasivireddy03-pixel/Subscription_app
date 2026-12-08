import clsx from 'clsx';
import { Skeleton } from '@/components/ui/Skeleton';
import { boundTracker } from '@/features/tickets/lib/ticketText';
import { useTicketList, useTickets } from '@/features/tickets/queries';

/** Trackers bound to jobs in progress, the devices someone is most likely to want to flip. */
export function TrackerPicker({
  selected,
  onPick,
}: {
  selected: string | null;
  onPick: (identifier: string) => void;
}) {
  const list = useTicketList({ status: 'IN_PROGRESS', sort: 'desc', page: 1, pageSize: 20 });
  const details = useTickets((list.data?.items ?? []).map((ticket) => ticket.id));

  const loading = list.isPending || details.some((detail) => detail.isPending);
  const trackers = details.flatMap((detail) => {
    const ticket = detail.data;
    if (!ticket) return [];
    const tracker = boundTracker(ticket);
    return tracker?.bound
      ? [
          {
            identifier: tracker.identifier,
            vehicleNumber: ticket.vehicleNumber,
            ticketId: ticket.id,
          },
        ]
      : [];
  });

  return (
    <div data-testid="tracker-picker">
      <p className="text-[13px] font-semibold text-ink-soft">Trackers on jobs in progress</p>
      {loading ? (
        <div className="mt-2 flex gap-2" role="status" aria-label="Loading trackers">
          <Skeleton className="h-9 w-52 rounded-full" />
          <Skeleton className="h-9 w-52 rounded-full" />
        </div>
      ) : list.isError ? (
        <p className="mt-1.5 text-[13px] text-muted">
          Could not load jobs in progress. Look a device up by its identifier instead.
        </p>
      ) : trackers.length === 0 ? (
        <p className="mt-1.5 text-[13px] text-muted">
          No job in progress has a tracker bound yet. Look a device up by its identifier instead.
        </p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {trackers.map((tracker) => (
            <li key={tracker.identifier}>
              <button
                type="button"
                onClick={() => onPick(tracker.identifier)}
                aria-pressed={selected === tracker.identifier}
                data-testid={`tracker-${tracker.identifier}`}
                className={clsx(
                  'flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] transition-colors',
                  selected === tracker.identifier
                    ? 'border-brand-500 bg-brand-50 text-brand-700'
                    : 'border-line bg-card text-ink hover:border-brand-300 hover:bg-brand-50',
                )}
              >
                <span className="code-like font-bold">{tracker.vehicleNumber}</span>
                <span className="code-like text-muted">{tracker.identifier}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
