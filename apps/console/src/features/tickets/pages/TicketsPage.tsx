import { Plus, SearchX, Ticket } from 'lucide-react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Page } from '@/components/ui/Page';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { SkeletonRows, Table, TableCard, TableMessage } from '@/components/ui/Table';
import { routes } from '@/lib/api';
import { useCan } from '@/lib/permissions';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { TicketFiltersBar } from '../components/TicketFiltersBar';
import { TICKET_COLUMNS, TicketRow, TicketTableHead } from '../components/TicketTable';
import { TICKETS_PAGE_SIZE, useTicketFilters } from '../lib/filters';
import { useTicketList } from '../queries';

export function TicketsPage() {
  const params = useParams();
  const openId = params.ticketId ? Number(params.ticketId) : null;
  useDocumentTitle(openId ? `Ticket ${openId}` : 'Tickets');
  const navigate = useNavigate();
  const location = useLocation();
  const canRaise = useCan(routes.tickets.create);
  const { filters, query, update, clear, active } = useTicketFilters();
  const list = useTicketList(query);

  const open = (id: number) =>
    void navigate({ pathname: `/tickets/${id}`, search: location.search });
  const items = list.data?.items ?? [];

  return (
    <Page
      fill
      testId="tickets-page"
      title="Tickets"
      description="Every installation and service job, from raised to closed."
      actions={
        canRaise ? (
          <ButtonLink
            to="/tickets/new"
            variant="primary"
            icon={<Plus size={16} strokeWidth={2} aria-hidden="true" />}
            data-testid="raise-ticket"
          >
            Raise ticket
          </ButtonLink>
        ) : null
      }
      toolbar={
        <TicketFiltersBar filters={filters} active={active} onChange={update} onClear={clear} />
      }
    >
      <TableCard
        footer={
          list.data ? (
            <Pagination
              page={filters.page}
              pageSize={TICKETS_PAGE_SIZE}
              total={list.data.total}
              onPageChange={(page) => update({ page })}
              noun="tickets"
            />
          ) : undefined
        }
      >
        <Table
          aria-label="Tickets"
          aria-busy={list.isFetching}
          className="min-w-[940px]"
          data-testid="tickets-table"
        >
          <TicketTableHead />
          <tbody className={list.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            {list.isPending ? (
              <SkeletonRows columns={TICKET_COLUMNS} rows={10} />
            ) : list.isError ? (
              <TableMessage columns={TICKET_COLUMNS}>
                <ErrorState
                  error={list.error}
                  title="Could not load tickets"
                  onRetry={() => void list.refetch()}
                />
              </TableMessage>
            ) : items.length === 0 ? (
              <TableMessage columns={TICKET_COLUMNS}>
                {active ? (
                  <EmptyState
                    icon={SearchX}
                    title="No tickets match these filters"
                    description="Try a different vehicle number, or widen the filters."
                    action={<Button onClick={clear}>Clear filters</Button>}
                  />
                ) : (
                  <EmptyState
                    icon={Ticket}
                    title="No tickets yet"
                    description="Raise the first ticket and it will be offered to technicians in its city."
                    action={
                      canRaise ? (
                        <ButtonLink to="/tickets/new" variant="primary">
                          Raise ticket
                        </ButtonLink>
                      ) : undefined
                    }
                  />
                )}
              </TableMessage>
            ) : (
              items.map((ticket) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  selected={ticket.id === openId}
                  onOpen={open}
                />
              ))
            )}
          </tbody>
        </Table>
      </TableCard>
      <Outlet />
    </Page>
  );
}
