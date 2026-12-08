import type { TicketEvent, TicketEventType } from '@fsm/contract';
import {
  Ban,
  CircleCheck,
  ClipboardCheck,
  FilePlus2,
  Hand,
  type LucideIcon,
  Megaphone,
  Send,
  TimerOff,
  Undo2,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
} from 'lucide-react';
import { formatDateTime } from '@/lib/format';

const ICON: Record<TicketEventType, LucideIcon> = {
  CREATED: FilePlus2,
  BROADCAST: Megaphone,
  ACCEPTED: Hand,
  ASSIGNED_MANUALLY: UserCheck,
  OFFERED: UserPlus,
  DECLINED: UserX,
  OFFER_EXPIRED: TimerOff,
  WITHDRAWN: UserMinus,
  STEP_COMPLETED: CircleCheck,
  SUBMITTED: Send,
  APPROVED: ClipboardCheck,
  REJECTED: Undo2,
  CANCELLED: Ban,
};

/** Every state change on the ticket, newest first. */
export function Timeline({ events }: { events: TicketEvent[] }) {
  // Oldest first keeps the API's order for events written in the same instant; then flip.
  const ordered = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).reverse();
  return (
    <ol className="space-y-0" data-testid="timeline">
      {ordered.map((event, index) => {
        const Icon = ICON[event.type];
        const isLast = index === ordered.length - 1;
        return (
          <li key={event.id} className="flex gap-3" data-event={event.type}>
            <div className="flex flex-col items-center">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sunken text-ink-soft">
                <Icon size={14} strokeWidth={2} aria-hidden="true" />
              </span>
              {isLast ? null : <span aria-hidden="true" className="my-1 w-px flex-1 bg-line" />}
            </div>
            <div className={isLast ? 'min-w-0 pb-0' : 'min-w-0 pb-4'}>
              <p className="pt-0.5 text-sm font-medium text-ink">{event.message}</p>
              <p className="text-[13px] text-muted">
                {formatDateTime(event.createdAt)}
                {event.actorName ? `, ${event.actorName}` : ''}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
