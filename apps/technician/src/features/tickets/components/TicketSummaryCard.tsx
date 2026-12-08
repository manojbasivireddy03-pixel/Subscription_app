import {
  formatDate,
  formatDateRange,
  PLAN_LABEL,
  ticketStatusLabel,
  type TicketDetail,
} from '@fsm/contract';
import { Mail } from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';
import { CallLink } from '@/components/ui/CallLink';
import { Card, LabelValue } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatPhone, groupDigits } from '@/lib/format';

/** A CRO contact is usually a phone number, occasionally an email address. */
function contactKind(contact: string): 'phone' | 'email' | 'text' {
  if (contact.includes('@')) return 'email';
  return contact.replace(/\D/g, '').length >= 8 ? 'phone' : 'text';
}

/** Everything the technician needs to find the vehicle and reach the people involved. */
export function TicketSummaryCard({ ticket }: { ticket: TicketDetail }) {
  const status = ticketStatusLabel(ticket);
  const cro = ticket.croContact;
  const croKind = cro ? contactKind(cro) : null;

  return (
    <Card data-testid="ticket-summary" className="flex flex-col gap-4">
      {/* The number never wraps; a long status drops to its own line instead. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="shrink-0">
          <p className="text-label text-muted">Fleet owner phone number</p>
          <p
            className="id-text text-xl font-bold whitespace-nowrap text-ink"
            data-testid="ticket-fo-phone"
          >
            {ticket.foPhone ? formatPhone(ticket.foPhone) : 'Not available'}
          </p>
        </div>
        <StatusBadge label={status.label} tone={status.tone} variant="pill" className="mt-0.5" />
      </div>

      {(ticket.foPhone || (cro && croKind !== 'text')) && (
        <div className="flex flex-col gap-2.5">
          {ticket.foPhone && (
            <CallLink
              phone={ticket.foPhone}
              ariaLabel="Call the fleet owner"
              testId="call-fo"
              className="flex-1"
            >
              Call fleet owner
            </CallLink>
          )}
          {cro && croKind === 'phone' && (
            <CallLink
              phone={cro}
              ariaLabel="Call the customer relationship officer"
              testId="call-cro"
              className="flex-1"
            >
              Call customer relationship officer
            </CallLink>
          )}
          {cro && croKind === 'email' && (
            <ButtonLink
              href={`mailto:${cro}`}
              data-testid="email-cro"
              className="flex-1"
              icon={<Mail size={18} strokeWidth={2} aria-hidden="true" />}
            >
              Email customer relationship officer
            </ButtonLink>
          )}
        </div>
      )}

      <dl className="flex flex-col gap-3 border-t border-line pt-4">
        <LabelValue label="Fleet owner name">{ticket.foName}</LabelValue>
        <LabelValue label="Appointment dates">
          <span className="id-text">
            {formatDateRange(ticket.appointmentFrom, ticket.appointmentTo)}
          </span>
        </LabelValue>
        <LabelValue label="Job completion due date">
          <span className="id-text">{formatDate(ticket.dueDate)}</span>
        </LabelValue>
        <LabelValue label="City and state">
          {ticket.city}, {ticket.state}
        </LabelValue>
        <LabelValue label="Street address" stacked>
          {ticket.streetAddress || 'Not provided'}
        </LabelValue>
        <LabelValue label="Vehicle registration number">
          <span className="id-text" data-testid="ticket-vehicle">
            {ticket.vehicleNumber}
          </span>
        </LabelValue>
        <LabelValue label="Customer relationship officer">
          {ticket.croName || cro ? (
            <>
              {ticket.croName && <span className="block">{ticket.croName}</span>}
              {cro && (
                <span className="id-text block whitespace-nowrap text-ink-soft">
                  {croKind === 'phone' ? formatPhone(cro) : cro}
                </span>
              )}
            </>
          ) : (
            'Not provided'
          )}
        </LabelValue>
        <LabelValue label="Device type">{PLAN_LABEL[ticket.plan]}</LabelValue>
        <LabelValue label="Relay installation">
          {ticket.relayInstallation ? 'Yes' : 'No'}
        </LabelValue>
        <LabelValue label="Service charge">
          {ticket.serviceChargeApplicable ? (
            <span className="inline-flex rounded-full bg-warning-soft px-2.5 py-0.5 text-label font-semibold text-warning">
              Applicable
            </span>
          ) : (
            'Not applicable'
          )}
        </LabelValue>
        {ticket.existingDeviceIdentifier && (
          <LabelValue label="Device already on the vehicle">
            <span className="id-text">{groupDigits(ticket.existingDeviceIdentifier)}</span>
          </LabelValue>
        )}
        {ticket.issueDescription && (
          <LabelValue label="Issue reported by the customer" stacked>
            {ticket.issueDescription}
          </LabelValue>
        )}
      </dl>
    </Card>
  );
}
