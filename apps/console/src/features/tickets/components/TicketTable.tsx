import { formatDate, type TicketSummary } from '@fsm/contract';
import { rowClass, Td, Th } from '@/components/ui/Table';
import { formatDay } from '@/lib/format';
import { ticketKind } from '../lib/ticketText';
import { TicketStatusBadge } from './TicketStatusBadge';

export const TICKET_COLUMNS = 8;

export function TicketTableHead() {
  return (
    <thead>
      <tr>
        <Th>ID</Th>
        <Th>Vehicle</Th>
        <Th>Type and plan</Th>
        <Th>Status</Th>
        <Th>City</Th>
        <Th>Assignee</Th>
        <Th>Due date</Th>
        <Th>Created</Th>
      </tr>
    </thead>
  );
}

/** One ticket per row. The whole row opens the drawer; the ID is the keyboard target. */
export function TicketRow({
  ticket,
  selected,
  onOpen,
}: {
  ticket: TicketSummary;
  selected: boolean;
  onOpen: (id: number) => void;
}) {
  return (
    <tr
      className={rowClass({ interactive: true, selected })}
      onClick={() => onOpen(ticket.id)}
      data-testid={`ticket-row-${ticket.id}`}
      data-status={ticket.status}
      data-selected={selected || undefined}
    >
      <Td className="code-like font-semibold">
        <button
          type="button"
          className="rounded-sm text-brand-600 hover:underline"
          aria-label={`Open ticket ${ticket.id}, ${ticket.vehicleNumber}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen(ticket.id);
          }}
        >
          {ticket.id}
        </button>
      </Td>
      <Td className="code-like font-bold whitespace-nowrap text-ink">{ticket.vehicleNumber}</Td>
      <Td className="whitespace-nowrap text-ink-soft">{ticketKind(ticket)}</Td>
      <Td>
        <TicketStatusBadge ticket={ticket} />
      </Td>
      <Td className="whitespace-nowrap text-ink-soft">{ticket.city}</Td>
      <Td className="max-w-44 truncate text-ink-soft">
        {ticket.assigneeName ?? <span className="text-muted">Nobody yet</span>}
      </Td>
      <Td className="whitespace-nowrap text-ink-soft tabular-nums">{formatDate(ticket.dueDate)}</Td>
      <Td className="whitespace-nowrap text-ink-soft tabular-nums">
        {formatDay(ticket.createdAt)}
      </Td>
    </tr>
  );
}
