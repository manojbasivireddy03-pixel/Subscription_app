import { formatAgo, type DashboardSummary, type TicketSummary } from '@fsm/contract';
import {
  ClipboardCheck,
  type LucideIcon,
  PartyPopper,
  Radio,
  ChevronRight,
  UserPlus,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card, SectionHeading } from '@/components/ui/Card';
import { Page } from '@/components/ui/Page';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useReviewQueue } from '@/features/reviews/queries';
import { TicketStatusBadge } from '@/features/tickets/components/TicketStatusBadge';
import { ticketKind } from '@/features/tickets/lib/ticketText';
import { useTicketList } from '@/features/tickets/queries';
import { routes } from '@/lib/api';
import { plural } from '@/lib/format';
import { useCan } from '@/lib/permissions';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { StatTile } from '../components/StatTile';
import { useDashboardSummary } from '../queries';

const ATTENTION_LIMIT = 6;

interface Tile {
  key: keyof DashboardSummary;
  testId: string;
  label: string;
  to: string;
  hint: (summary: DashboardSummary) => string;
  emphasis?: 'warning' | 'info' | 'danger';
  /** About the field team or the stock, which only the admin manages. */
  adminOnly?: boolean;
}

const TILES: Tile[] = [
  {
    key: 'awaitingDispatch',
    testId: 'stat-awaiting-dispatch',
    label: 'Needs a technician',
    to: '/tickets?status=PENDING_DISPATCH&sort=asc',
    hint: () => 'New from sales, or rejected: choose who goes',
    emphasis: 'danger',
  },
  {
    key: 'unclaimed',
    testId: 'stat-unclaimed',
    label: 'Waiting for acceptance',
    to: '/tickets?status=OPEN',
    hint: () => 'Offered, no technician has accepted yet',
    emphasis: 'warning',
  },
  {
    key: 'assigned',
    testId: 'stat-assigned',
    label: 'Assigned',
    to: '/tickets?status=ASSIGNED',
    hint: () => 'Accepted, work not started',
  },
  {
    key: 'inProgress',
    testId: 'stat-in-progress',
    label: 'In progress',
    to: '/tickets?status=IN_PROGRESS',
    hint: () => 'Technician is on the steps',
  },
  {
    key: 'inReview',
    testId: 'stat-in-review',
    label: 'In review',
    to: '/tickets?status=IN_REVIEW',
    hint: () => 'Waiting for the IoT team',
    emphasis: 'info',
  },
  {
    key: 'rework',
    testId: 'stat-rework',
    label: 'Rework',
    to: '/tickets?status=REWORK',
    hint: () => 'Sent back to the technician',
    emphasis: 'danger',
  },
  {
    key: 'closedThisWeek',
    testId: 'stat-closed-this-week',
    label: 'Closed this week',
    to: '/tickets?status=CLOSED',
    hint: () => 'Approved and activated',
  },
  {
    key: 'techniciansOnline',
    testId: 'stat-technicians-online',
    label: 'Technicians online',
    to: '/technicians',
    hint: (s) => `of ${s.techniciansTotal} on the roster`,
    adminOnly: true,
  },
  {
    key: 'devicesInStock',
    testId: 'stat-devices-in-stock',
    label: 'Devices in stock',
    to: '/inventory?status=IN_STOCK',
    hint: () => 'In the warehouse, ready to issue',
    adminOnly: true,
  },
];

function AttentionRow({
  ticket,
  to,
  meta,
  testId,
}: {
  ticket: TicketSummary;
  to: string;
  meta: ReactNode;
  testId: string;
}) {
  return (
    <li>
      <Link
        to={to}
        data-testid={testId}
        className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface"
      >
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2">
            <span className="code-like text-sm font-bold text-ink">{ticket.vehicleNumber}</span>
            <span className="code-like text-[13px] text-muted">ID {ticket.id}</span>
          </p>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {ticketKind(ticket)}, {ticket.city}
          </p>
        </div>
        <div className="shrink-0 text-right text-[13px] text-ink-soft">{meta}</div>
        <ChevronRight
          size={20}
          strokeWidth={2}
          aria-hidden="true"
          className="shrink-0 text-faint"
        />
      </Link>
    </li>
  );
}

function AttentionList({
  title,
  icon,
  query,
  total,
  emptyTitle,
  emptyDescription,
  viewAllTo,
  viewAllLabel,
  renderRow,
  testId,
}: {
  title: string;
  icon: LucideIcon;
  query: {
    data: { items: TicketSummary[]; total: number } | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => void;
  };
  total: number | undefined;
  emptyTitle: string;
  emptyDescription: string;
  viewAllTo: string;
  viewAllLabel: string;
  renderRow: (ticket: TicketSummary) => ReactNode;
  testId: string;
}) {
  const items = query.data?.items.slice(0, ATTENTION_LIMIT) ?? [];
  const count = total ?? query.data?.total;
  return (
    <Card className="flex flex-col overflow-hidden" data-testid={testId}>
      <SectionHeading
        className="border-b border-line px-5 py-3"
        title={title}
        aside={count === undefined ? undefined : plural(count, 'ticket')}
        action={
          count && count > 0 ? (
            <Link
              to={viewAllTo}
              className="shrink-0 text-[13px] font-semibold text-brand-600 hover:text-brand-700 hover:underline"
            >
              {viewAllLabel}
            </Link>
          ) : null
        }
      />
      {query.isPending ? (
        <div className="space-y-4 px-5 py-4" role="status" aria-label={`Loading ${title}`}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} className="py-8" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={icon}
          title={emptyTitle}
          description={emptyDescription}
          className="py-9"
        />
      ) : (
        <ul className="divide-y divide-line">{items.map(renderRow)}</ul>
      )}
    </Card>
  );
}

function byCreatedAsc(a: TicketSummary, b: TicketSummary): number {
  return a.createdAt.localeCompare(b.createdAt);
}

export function DashboardPage() {
  useDocumentTitle('Dashboard');
  const summary = useDashboardSummary();
  const canReview = useCan(routes.tickets.review);
  const canDispatch = useCan(routes.tickets.assign);
  const canManageTeam = useCan(routes.technicians.create);

  const unclaimed = useTicketList({ status: 'OPEN', sort: 'asc', page: 1, pageSize: 25 });
  const toDispatch = useTicketList({
    status: 'PENDING_DISPATCH',
    sort: 'asc',
    page: 1,
    pageSize: ATTENTION_LIMIT,
  });
  const reviewQueue = useReviewQueue();

  const unclaimedSorted = unclaimed.data
    ? { ...unclaimed.data, items: [...unclaimed.data.items].sort(byCreatedAsc) }
    : undefined;

  return (
    <Page testId="dashboard-page" title="Dashboard" description="Where every job stands right now.">
      {summary.isError ? (
        <Card>
          <ErrorState
            error={summary.error}
            title="Could not load the counters"
            onRetry={() => void summary.refetch()}
            className="py-8"
          />
        </Card>
      ) : (
        <div
          className={`grid grid-cols-2 gap-3 ${canManageTeam ? 'lg:grid-cols-3 2xl:grid-cols-5' : 'lg:grid-cols-4'}`}
          data-testid="stat-tiles"
        >
          {TILES.filter((tile) => canManageTeam || !tile.adminOnly).map((tile) => (
            <StatTile
              key={tile.key}
              testId={tile.testId}
              label={tile.label}
              to={tile.to}
              value={summary.data?.[tile.key]}
              hint={summary.data ? tile.hint(summary.data) : undefined}
              emphasis={tile.emphasis}
            />
          ))}
        </div>
      )}

      <h2 className="mt-9 mb-3 text-lg font-bold text-ink">Needs attention</h2>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <AttentionList
          testId="attention-dispatch"
          title="Needs a technician, oldest first"
          icon={PartyPopper}
          query={{ ...toDispatch, refetch: () => void toDispatch.refetch() }}
          total={summary.data?.awaitingDispatch}
          emptyTitle="Nothing is waiting for you"
          emptyDescription="Tickets from new sales, and jobs a technician rejected, appear here."
          viewAllTo="/tickets?status=PENDING_DISPATCH&sort=asc"
          viewAllLabel="See all to assign"
          renderRow={(ticket) => (
            <AttentionRow
              key={ticket.id}
              ticket={ticket}
              to={`/tickets/${ticket.id}?status=PENDING_DISPATCH&sort=asc`}
              testId={`attention-dispatch-${ticket.id}`}
              meta={
                <>
                  <span className="flex items-center justify-end gap-1.5 font-semibold text-danger">
                    <UserPlus size={14} strokeWidth={2} aria-hidden="true" />
                    {canDispatch ? 'Choose a technician' : 'Waiting for admin'}
                  </span>
                  <span className="text-muted">raised {formatAgo(ticket.createdAt)}</span>
                </>
              }
            />
          )}
        />
        <AttentionList
          testId="attention-unclaimed"
          title="Waiting for acceptance, oldest first"
          icon={PartyPopper}
          query={{ ...unclaimed, data: unclaimedSorted, refetch: () => void unclaimed.refetch() }}
          total={summary.data?.unclaimed}
          emptyTitle="No offer is waiting for an answer"
          emptyDescription="Jobs offered to technicians appear here until someone accepts."
          viewAllTo="/tickets?status=OPEN&sort=asc"
          viewAllLabel="See all waiting"
          renderRow={(ticket) => (
            <AttentionRow
              key={ticket.id}
              ticket={ticket}
              to={`/tickets/${ticket.id}?status=OPEN&sort=asc`}
              testId={`attention-unclaimed-${ticket.id}`}
              meta={
                <>
                  <span className="flex items-center justify-end gap-1.5 font-semibold text-warning">
                    <Radio size={14} strokeWidth={2} aria-hidden="true" />
                    Offered
                  </span>
                  <span className="text-muted">raised {formatAgo(ticket.createdAt)}</span>
                </>
              }
            />
          )}
        />
        <AttentionList
          testId="attention-review"
          title="Waiting for review"
          icon={ClipboardCheck}
          query={{ ...reviewQueue, refetch: () => void reviewQueue.refetch() }}
          total={summary.data?.inReview}
          emptyTitle="Nothing is waiting for review"
          emptyDescription="Submitted installs appear here for the IoT team."
          viewAllTo={canReview ? '/reviews' : '/tickets?status=IN_REVIEW'}
          viewAllLabel={canReview ? 'Open review queue' : 'See all in review'}
          renderRow={(ticket) => (
            <AttentionRow
              key={ticket.id}
              ticket={ticket}
              to={canReview ? `/reviews/${ticket.id}` : `/tickets/${ticket.id}?status=IN_REVIEW`}
              testId={`attention-review-${ticket.id}`}
              meta={
                <>
                  <TicketStatusBadge ticket={ticket} />
                  <span className="mt-0.5 block text-muted">
                    by {ticket.assigneeName ?? 'unknown technician'}
                  </span>
                </>
              }
            />
          )}
        />
      </div>
    </Page>
  );
}
