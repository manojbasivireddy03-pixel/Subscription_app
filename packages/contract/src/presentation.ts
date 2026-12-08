import type { Plan, TicketStatus, TicketType } from './enums';
import { RULES } from './workflows';

/** Colour intent for a status dot or badge. Each app maps tones to its own theme. */
export type Tone = 'neutral' | 'info' | 'progress' | 'success' | 'warning' | 'danger';

const TYPE_LABEL: Record<TicketType, string> = {
  INSTALLATION: 'Installation',
  SERVICE: 'Service',
};

const PLAN_SUFFIX: Partial<Record<Plan, string>> = {
  FUEL_SENSOR: 'Fuel Sensor',
  DASHCAM: 'Dashcam',
};

export function ticketTypeLabel(type: TicketType): string {
  return TYPE_LABEL[type];
}

/**
 * The status line on ticket cards and the detail header.
 * e.g. "Installation", "Service", "Installation in progress (Fuel Sensor)", "Under IoT review".
 */
export function ticketStatusLabel(t: { type: TicketType; plan: Plan; status: TicketStatus }): {
  label: string;
  tone: Tone;
} {
  const base = TYPE_LABEL[t.type];
  const suffix = PLAN_SUFFIX[t.plan] ? ` (${PLAN_SUFFIX[t.plan]})` : '';
  switch (t.status) {
    case 'PENDING_DISPATCH':
      return { label: `${base} · Needs a technician`, tone: 'warning' };
    case 'OPEN':
      return { label: `${base} · Waiting for acceptance`, tone: 'warning' };
    case 'ASSIGNED':
      return { label: base, tone: 'neutral' };
    case 'IN_PROGRESS':
      return { label: `${base} in progress${suffix}`, tone: 'progress' };
    case 'IN_REVIEW':
      return { label: 'Under IoT review', tone: 'info' };
    case 'REWORK':
      return { label: 'Rework needed', tone: 'danger' };
    case 'CLOSED':
      return { label: base, tone: 'success' };
    case 'CANCELLED':
      return { label: `${base} · Cancelled`, tone: 'neutral' };
  }
}

/**
 * "Installation pending since 54 days" banner on open ticket cards.
 * Counts whole days since the ticket was raised. Returns null when no banner is due.
 */
export function pendingBanner(
  t: { type: TicketType; status: TicketStatus; createdAt: string },
  now: Date = new Date(),
): { days: number; severity: 'warning' | 'critical'; text: string } | null {
  if (t.status !== 'ASSIGNED' && t.status !== 'IN_PROGRESS' && t.status !== 'REWORK') return null;
  const days = Math.floor((now.getTime() - new Date(t.createdAt).getTime()) / 86_400_000);
  if (days < RULES.pendingWarnDays) return null;
  return {
    days,
    severity: days >= RULES.pendingCriticalDays ? 'critical' : 'warning',
    text: `${TYPE_LABEL[t.type]} pending since ${days} days`,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2025-03-01" -> "01 Mar 2025" */
export function formatDate(dateOnly: string): string {
  const [y, m, d] = dateOnly.slice(0, 10).split('-');
  return `${d} ${MONTHS[Number(m) - 1] ?? ''} ${y}`;
}

/** ("2025-05-13", "2025-05-14") -> "13 May - 14 May 2025" */
export function formatDateRange(from: string, to: string): string {
  if (from === to) return formatDate(from);
  const [fy, fm, fd] = from.split('-');
  const sameYear = fy === to.slice(0, 4);
  const left = `${fd} ${MONTHS[Number(fm) - 1] ?? ''}${sameYear ? '' : ` ${fy}`}`;
  return `${left} - ${formatDate(to)}`;
}

/** "0 minutes ago", "3 hours ago", "No data" */
export function formatAgo(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'No data';
  const mins = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} days ago`;
}
