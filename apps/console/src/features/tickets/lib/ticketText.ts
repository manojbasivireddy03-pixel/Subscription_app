import {
  PLAN_LABEL,
  type Plan,
  type TicketDetail,
  type TicketType,
  ticketTypeLabel,
} from '@fsm/contract';

/** "Installation, AIS-4G": job type plus the plan the fleet owner bought. */
export function ticketKind(ticket: { type: TicketType; plan: Plan }): string {
  return `${ticketTypeLabel(ticket.type)}, ${PLAN_LABEL[ticket.plan]}`;
}

/** Statuses a sales or admin user may still cancel from (anything before CLOSED). */
export function isCancellable(ticket: { status: TicketDetail['status'] }): boolean {
  return ticket.status !== 'CLOSED' && ticket.status !== 'CANCELLED';
}

/**
 * The "Offered to N technicians" line the API wrote to the timeline when the ticket was
 * raised (its first broadcast; later re-broadcasts add their own lines).
 */
export function initialBroadcast(
  ticket: TicketDetail,
): { message: string; count: number | null } | null {
  const first = ticket.events
    .filter((event) => event.type === 'BROADCAST')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!first) return null;
  const match = /\d+/.exec(first.message);
  return { message: first.message, count: match ? Number(match[0]) : null };
}

/** Trackers carry the telemetry; fuel sensors and relays ride on them. */
export function boundTracker(ticket: TicketDetail): { identifier: string; bound: boolean } | null {
  const tracker = ticket.devices.find((d) => d.type !== 'FUEL_SENSOR' && d.type !== 'RELAY');
  if (tracker) return { identifier: tracker.identifier, bound: true };
  if (ticket.existingDeviceIdentifier) {
    return { identifier: ticket.existingDeviceIdentifier, bound: false };
  }
  return null;
}
