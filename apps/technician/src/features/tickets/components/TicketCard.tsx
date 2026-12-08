import { formatDate, pendingBanner, ticketStatusLabel, type TicketSummary } from '@fsm/contract';
import clsx from 'clsx';
import { ChevronRight, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CallLink } from '@/components/ui/CallLink';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { paths } from '@/lib/paths';

/**
 * One ticket in the list. The whole card opens the ticket (the footer link is stretched
 * over it); "Call fleet owner" sits above that layer so it dials instead.
 */
export function TicketCard({ ticket }: { ticket: TicketSummary }) {
  const status = ticketStatusLabel(ticket);
  const pending = pendingBanner(ticket);

  return (
    <article
      data-testid={`ticket-card-${ticket.id}`}
      data-status={ticket.status}
      className="relative overflow-hidden rounded-card bg-card shadow-card"
    >
      <div className="flex flex-col gap-3 p-4">
        {/* The vehicle number never truncates; a long status drops to its own line instead. */}
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h3 className="id-text shrink-0 text-lg font-bold text-ink">{ticket.vehicleNumber}</h3>
          <StatusBadge label={status.label} tone={status.tone} variant="pill" />
        </header>

        <dl className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="shrink-0 text-label text-muted">Assigned to</dt>
            <dd className="min-w-0 truncate text-body font-medium text-ink">
              {ticket.assigneeName ?? 'Not assigned'}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="shrink-0 text-label text-muted">Job completion due date</dt>
            <dd className="id-text text-body font-medium text-ink">{formatDate(ticket.dueDate)}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="shrink-0 text-label text-muted">Fleet owner phone number</dt>
            <dd>
              {ticket.foPhone ? (
                <CallLink
                  phone={ticket.foPhone}
                  ariaLabel={`Call the fleet owner of ${ticket.vehicleNumber}`}
                  testId={`call-fo-${ticket.id}`}
                  className="relative z-10"
                >
                  Call fleet owner
                </CallLink>
              ) : (
                <span className="text-body text-muted">Not available</span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {pending && (
        <p
          data-testid={`ticket-pending-${ticket.id}`}
          className={clsx(
            'flex items-center gap-2 px-4 py-2 text-label font-semibold',
            pending.severity === 'critical'
              ? 'bg-danger-soft text-danger'
              : 'bg-warning-soft text-warning',
          )}
        >
          <Clock size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          {pending.text}
        </p>
      )}

      <Link
        to={paths.ticket(ticket.id)}
        aria-label={`Open ticket ${ticket.id}, ${ticket.vehicleNumber}`}
        className="flex min-h-12 items-center justify-between border-t border-line pr-2.5 pl-4 after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-600"
      >
        <span className="id-text text-label font-semibold text-muted">ID {ticket.id}</span>
        <ChevronRight size={20} strokeWidth={2} aria-hidden="true" className="text-muted" />
      </Link>
    </article>
  );
}

export function TicketCardSkeleton() {
  return (
    <div aria-hidden="true" className="rounded-card bg-card p-4 shadow-card">
      <div className="flex justify-between">
        <div className="h-6 w-32 animate-pulse rounded-md bg-sunken" />
        <div className="h-6 w-24 animate-pulse rounded-full bg-sunken" />
      </div>
      <div className="mt-4 flex flex-col gap-3">
        <div className="h-4 w-full animate-pulse rounded-md bg-sunken" />
        <div className="h-4 w-full animate-pulse rounded-md bg-sunken" />
        <div className="h-10 w-full animate-pulse rounded-md bg-sunken" />
      </div>
    </div>
  );
}
