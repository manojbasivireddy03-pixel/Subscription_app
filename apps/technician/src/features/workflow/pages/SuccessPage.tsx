import { Check } from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { NotFoundPage } from '@/app/NotFoundPage';
import { buttonClasses } from '@/components/ui/Button';
import { ActionBar } from '@/components/ui/Screen';
import { ticketListPath } from '@/features/tickets/listState';
import { useTicket } from '@/features/tickets/queries';
import { parseTicketId } from '@/lib/params';
import { paths } from '@/lib/paths';

/** Shown once the job is with the IoT team. */
export function SuccessPage() {
  const ticketId = parseTicketId(useParams().id);
  const ticket = useTicket(ticketId).data;

  if (ticketId === null) return <NotFoundPage />;
  // Only true once the job has actually been handed over; otherwise the ticket knows best.
  if (ticket && ticket.status !== 'IN_REVIEW' && ticket.status !== 'CLOSED') {
    return <Navigate to={paths.ticket(ticketId)} replace />;
  }

  return (
    <>
      <main
        className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-12 text-center"
        data-testid="success-screen"
      >
        <div
          aria-hidden="true"
          className="flex size-24 animate-pop-in items-center justify-center rounded-full bg-success text-white shadow-raised"
        >
          <Check size={48} strokeWidth={3} />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold text-ink" data-testid="success-title">
            Data captured successfully!
          </h1>
          <p className="mt-2 text-body text-ink-soft" data-testid="success-text">
            IoT team will review before activating
          </p>
        </div>
        <p className="id-text rounded-full bg-sunken px-3.5 py-1.5 text-label font-semibold text-ink-soft">
          {ticket ? `${ticket.vehicleNumber} · ` : ''}ID {ticketId}
        </p>
      </main>
      <ActionBar>
        <Link
          to={ticketListPath()}
          replace
          data-testid="success-done"
          className={buttonClasses({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          Done
        </Link>
      </ActionBar>
    </>
  );
}
