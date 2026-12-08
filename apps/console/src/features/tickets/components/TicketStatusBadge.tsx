import {
  type Plan,
  type TicketStatus,
  type TicketType,
  ticketStatusLabel,
  ticketTypeLabel,
} from '@fsm/contract';
import { Badge } from '@/components/ui/Badge';
import { TICKET_STATUS_NAME } from '@/lib/labels';

/**
 * Status badge from the contract's `ticketStatusLabel` (label and tone).
 *
 * For ASSIGNED and CLOSED that label is just the job type ("Installation"), which in a
 * table that already has a type column would leave colour as the only signal. In those
 * two cases the plain status name is appended in the contract's own "Type · State" form.
 */
export function TicketStatusBadge({
  ticket,
  className,
}: {
  ticket: { type: TicketType; plan: Plan; status: TicketStatus };
  className?: string;
}) {
  const { label, tone } = ticketStatusLabel(ticket);
  const text =
    label === ticketTypeLabel(ticket.type)
      ? `${label} · ${TICKET_STATUS_NAME[ticket.status]}`
      : label;
  return (
    <Badge tone={tone} className={className}>
      {text}
    </Badge>
  );
}
