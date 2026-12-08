import { EDITABLE_STATUSES, type TicketStatus } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import { type Actor, isStaff } from '../../core/auth';
import { forbidden, invalidState, notFound } from '../../core/errors';
import type { Db } from '../../db/client';
import { type TicketRow, tickets } from '../../db/schema';

const MAX_TICKET_ID = 2_147_483_647;

/** Ticket ids are 32-bit integers; anything else cannot exist and must not reach the database. */
const isTicketId = (id: number): boolean => Number.isInteger(id) && id > 0 && id <= MAX_TICKET_ID;

export async function requireTicket(db: Db, id: number): Promise<TicketRow> {
  const [ticket] = isTicketId(id)
    ? await db.select().from(tickets).where(eq(tickets.id, id)).limit(1)
    : [];
  if (!ticket) throw notFound(`Ticket ${id} does not exist`);
  return ticket;
}

/**
 * Read the ticket and hold its row until the transaction ends, so a decision made on its
 * status (complete a step, re-broadcast, assign) cannot be overtaken by a concurrent
 * accept, cancel or review.
 */
export async function lockTicket(tx: Db, id: number): Promise<TicketRow> {
  const [ticket] = isTicketId(id)
    ? await tx.select().from(tickets).where(eq(tickets.id, id)).limit(1).for('update')
    : [];
  if (!ticket) throw notFound(`Ticket ${id} does not exist`);
  return ticket;
}

export const isAssignee = (actor: Pick<Actor, 'id'>, ticket: TicketRow): boolean =>
  ticket.assigneeId === actor.id;

/** Staff see every ticket; a technician only the ones assigned to them. */
export function assertCanView(actor: Actor, ticket: TicketRow): void {
  if (isStaff(actor) || isAssignee(actor, ticket)) return;
  throw forbidden('This ticket is assigned to someone else');
}

export function assertAssignee(actor: Actor, ticket: TicketRow): void {
  if (!isAssignee(actor, ticket)) throw forbidden('Only the assigned technician can do this');
}

export const isEditable = (status: TicketStatus): boolean =>
  (EDITABLE_STATUSES as readonly TicketStatus[]).includes(status);

const NOT_EDITABLE_REASON: Partial<Record<TicketStatus, string>> = {
  OPEN: 'This ticket has not been assigned yet',
  IN_REVIEW: 'This ticket is with the IoT team for review and cannot be changed',
  CLOSED: 'This ticket is closed',
  CANCELLED: 'This ticket was cancelled',
};

export function assertEditable(ticket: TicketRow): void {
  if (isEditable(ticket.status)) return;
  throw invalidState(NOT_EDITABLE_REASON[ticket.status] ?? 'This ticket cannot be changed now');
}

/** The usual guard for anything a technician does to their own job. */
export async function requireEditableTicketOf(
  db: Db,
  actor: Actor,
  ticketId: number,
): Promise<TicketRow> {
  const ticket = await requireTicket(db, ticketId);
  assertAssignee(actor, ticket);
  assertEditable(ticket);
  return ticket;
}
