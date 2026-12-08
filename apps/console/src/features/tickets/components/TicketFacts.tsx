import { telHref } from '@fsm/brand';
import {
  formatDate,
  formatDateRange,
  PLAN_LABEL,
  type TicketDetail,
  ticketTypeLabel,
} from '@fsm/contract';
import { Phone } from 'lucide-react';
import { Fact, Facts } from '@/components/ui/Card';
import { formatDateTime, formatPhone } from '@/lib/format';

/** Every field of the ticket as label / value pairs, in the order sales entered them. */
export function TicketFacts({ ticket }: { ticket: TicketDetail }) {
  const cro = [ticket.croName, ticket.croContact ? formatPhone(ticket.croContact) : null]
    .filter(Boolean)
    .join(', ');
  return (
    <Facts>
      <Fact label="Job type">{ticketTypeLabel(ticket.type)}</Fact>
      <Fact label="Device type (plan)">{PLAN_LABEL[ticket.plan]}</Fact>
      <Fact label="Vehicle number" codeLike>
        {ticket.vehicleNumber}
      </Fact>
      <Fact label="Assigned to">{ticket.assigneeName ?? 'Nobody yet'}</Fact>
      <Fact label="FO name">{ticket.foName}</Fact>
      <Fact label="FO phone number" codeLike>
        {ticket.foPhone ? (
          <a
            href={telHref(ticket.foPhone)}
            className="inline-flex items-center gap-1.5 text-brand-600 hover:text-brand-700 hover:underline"
          >
            <Phone size={14} strokeWidth={2} aria-hidden="true" />
            {formatPhone(ticket.foPhone)}
          </a>
        ) : (
          'Not provided'
        )}
      </Fact>
      <Fact label="Appointment date">
        {formatDateRange(ticket.appointmentFrom, ticket.appointmentTo)}
      </Fact>
      <Fact label="Due date">{formatDate(ticket.dueDate)}</Fact>
      <Fact label="City, state">
        {ticket.city}, {ticket.state}
      </Fact>
      <Fact label="CRO contact">{cro || 'Not recorded'}</Fact>
      <Fact label="Street address" wide>
        {ticket.streetAddress || 'Not provided'}
      </Fact>
      <Fact label="Relay installation">{ticket.relayInstallation ? 'Yes' : 'No'}</Fact>
      <Fact label="Service charge">
        {ticket.serviceChargeApplicable ? 'Applicable' : 'Not applicable'}
      </Fact>
      {ticket.type === 'SERVICE' || ticket.issueDescription ? (
        <Fact label="Issue reported" wide>
          {ticket.issueDescription || 'Not described'}
        </Fact>
      ) : null}
      {ticket.type === 'SERVICE' || ticket.existingDeviceIdentifier ? (
        <Fact label="Device already on the vehicle" codeLike>
          {ticket.existingDeviceIdentifier ?? 'Not recorded'}
        </Fact>
      ) : null}
      <Fact label="Raised">{formatDateTime(ticket.createdAt)}</Fact>
      {ticket.assignedAt ? <Fact label="Assigned">{formatDateTime(ticket.assignedAt)}</Fact> : null}
      {ticket.closedAt ? (
        <Fact label={ticket.status === 'CANCELLED' ? 'Cancelled' : 'Closed'}>
          {formatDateTime(ticket.closedAt)}
        </Fact>
      ) : null}
    </Facts>
  );
}
