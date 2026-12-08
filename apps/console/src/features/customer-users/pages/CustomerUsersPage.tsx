import {
  CUSTOMER_USER_ROLE_HINT,
  CUSTOMER_USER_ROLE_LABEL,
  type CustomerUser,
  type CustomerUserListQuery,
  CustomerUserRole,
} from '@fsm/contract';
import clsx from 'clsx';
import { Pencil, Search, UserPlus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { Page } from '@/components/ui/Page';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState } from '@/components/ui/States';
import {
  rowClass,
  SkeletonRows,
  Table,
  TableCard,
  TableMessage,
  Td,
  Th,
} from '@/components/ui/Table';
import { toast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDay, formatPhone } from '@/lib/format';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { CustomerUserDialog } from '../components/CustomerUserDialog';
import { SeatMeter } from '../components/SeatMeter';
import { useCustomerOptions, useCustomerUsers, useUpdateCustomerUser } from '../queries';

const PAGE_SIZE = 25;
const COLUMNS = 6;

type StatusView = 'all' | 'ACTIVE' | 'INACTIVE';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** Can sign in / blocked, straight from the row. */
function AccessSwitch({ user }: { user: CustomerUser }) {
  const update = useUpdateCustomerUser();
  return (
    <input
      type="checkbox"
      role="switch"
      checked={user.active}
      disabled={update.isPending}
      aria-label={`${user.fullName} can sign in`}
      title={
        user.active
          ? 'Can sign in. Turn off to block access.'
          : 'Blocked. Turn on to allow sign-in.'
      }
      onChange={(event) =>
        update.mutate(
          { id: user.id, body: { active: event.target.checked } },
          {
            onSuccess: (saved) =>
              toast.success(
                saved.active
                  ? `${saved.fullName} can sign in again.`
                  : `${saved.fullName} can no longer sign in. Their seat is free.`,
              ),
            onError: (error) => toast.error(errorMessage(error)),
          },
        )
      }
      data-testid={`customer-user-toggle-${user.id}`}
      className="relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-faint transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:shadow-card before:transition-transform checked:bg-brand-600 checked:before:translate-x-5 disabled:cursor-wait"
    />
  );
}

/** People at each customer who sign in to its software, within their plan's users. Admins only. */
export function CustomerUsersPage() {
  useDocumentTitle('Subscription users');
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [role, setRole] = useState<CustomerUserRole | ''>('');
  const [view, setView] = useState<StatusView>('all');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<CustomerUser | 'new' | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  const customers = useCustomerOptions();

  const query: CustomerUserListQuery = {
    page,
    pageSize: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(customerId ? { customerId } : {}),
    ...(role ? { role } : {}),
    ...(view !== 'all' ? { status: view } : {}),
  };
  const list = useCustomerUsers(query);
  const items = list.data?.items ?? [];
  const counts = list.data?.counts;
  const filtered = Boolean(q || customerId || role || view !== 'all');

  const reset =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  const views: Array<{ view: StatusView; label: string; count: number | null }> = [
    { view: 'all', label: 'All users', count: counts ? counts.active + counts.inactive : null },
    { view: 'ACTIVE', label: 'Can sign in', count: counts?.active ?? null },
    { view: 'INACTIVE', label: 'Blocked', count: counts?.inactive ?? null },
  ];

  return (
    <Page
      fill
      testId="customer-users-page"
      title="Subscription users"
      description="People at each customer who sign in to their software. A customer can have as many active users as its software plan allows."
      actions={
        <Button
          variant="primary"
          onClick={() => setDialog('new')}
          icon={<UserPlus size={16} strokeWidth={2} aria-hidden="true" />}
          data-testid="add-customer-user"
        >
          Add user
        </Button>
      }
      toolbar={
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="User status">
            {views.map((item) => {
              const selected = view === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => reset(setView)(item.view)}
                  data-testid={`customer-users-view-${item.view}`}
                  className={clsx(
                    'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold transition-colors',
                    selected
                      ? 'border-brand-600 bg-brand-50 text-brand-600'
                      : 'border-line bg-card text-ink-soft hover:text-ink',
                  )}
                >
                  {item.label}
                  {item.count !== null ? (
                    <span
                      className={clsx(
                        'code-like rounded-full px-1.5 text-xs',
                        selected ? 'bg-brand-600 text-white' : 'bg-sunken text-ink-soft',
                      )}
                    >
                      {item.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-end gap-2.5" role="search" aria-label="Filter users">
            <TextField
              label="Search users"
              hideLabel
              type="search"
              placeholder="Name, email or customer"
              value={search}
              onChange={(event) => reset(setSearch)(event.target.value)}
              leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
              wrapperClassName="min-w-56 flex-1 basis-56 max-w-80"
              data-testid="customer-users-search"
            />
            <SelectField
              label="Customer"
              hideLabel
              value={customerId}
              onChange={(event) => reset(setCustomerId)(event.target.value)}
              wrapperClassName="w-60"
              data-testid="customer-users-customer"
            >
              <option value="">All customers</option>
              {(customers.data ?? []).map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Role"
              hideLabel
              value={role}
              onChange={(event) =>
                reset(setRole)(CustomerUserRole.safeParse(event.target.value).data ?? '')
              }
              wrapperClassName="w-44"
              data-testid="customer-users-role"
            >
              <option value="">All roles</option>
              {CustomerUserRole.options.map((option) => (
                <option key={option} value={option}>
                  {CUSTOMER_USER_ROLE_LABEL[option]}
                </option>
              ))}
            </SelectField>
          </div>
        </div>
      }
    >
      <TableCard
        footer={
          list.data ? (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={list.data.total}
              onPageChange={setPage}
              noun="users"
            />
          ) : undefined
        }
      >
        <Table
          aria-label="Subscription users"
          aria-busy={list.isFetching}
          className="min-w-[980px]"
          data-testid="customer-users-table"
        >
          <thead>
            <tr>
              <Th>User</Th>
              <Th>Role</Th>
              <Th>Customer</Th>
              <Th>Seats used</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody className={list.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            {list.isPending ? (
              <SkeletonRows columns={COLUMNS} rows={8} />
            ) : list.isError ? (
              <TableMessage columns={COLUMNS}>
                <ErrorState
                  error={list.error}
                  title="Could not load users"
                  onRetry={() => void list.refetch()}
                />
              </TableMessage>
            ) : items.length === 0 ? (
              <TableMessage columns={COLUMNS}>
                <EmptyState
                  icon={UsersRound}
                  title={filtered ? 'No user matches' : 'No subscription users yet'}
                  description={
                    filtered
                      ? 'Try another search or filter.'
                      : 'Add the people at each customer who sign in to their software. The customer needs an active software plan first.'
                  }
                />
              </TableMessage>
            ) : (
              items.map((user) => (
                <tr
                  key={user.id}
                  className={clsx(rowClass(), !user.active && 'bg-surface/60')}
                  data-testid={`customer-user-row-${user.id}`}
                >
                  <Td>
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={clsx(
                          'flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                          user.active ? 'bg-brand-50 text-brand-600' : 'bg-sunken text-muted',
                        )}
                      >
                        {initials(user.fullName)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{user.fullName}</p>
                        <p className="truncate text-[13px] text-muted">{user.email}</p>
                        {user.phone ? (
                          <p className="code-like text-[13px] text-muted">
                            {formatPhone(user.phone)}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <span
                      className="cursor-help font-semibold text-ink underline decoration-line decoration-dotted underline-offset-4"
                      title={CUSTOMER_USER_ROLE_HINT[user.role]}
                    >
                      {CUSTOMER_USER_ROLE_LABEL[user.role]}
                    </span>
                  </Td>
                  <Td>
                    <span className="font-semibold text-ink">{user.customerName}</span>
                    <p className="text-[13px] text-muted">Added {formatDay(user.createdAt)}</p>
                  </Td>
                  <Td>
                    <SeatMeter used={user.seats.used} allowed={user.seats.allowed} />
                  </Td>
                  <Td>
                    <Badge tone={user.active ? 'success' : 'neutral'}>
                      {user.active ? 'Can sign in' : 'Blocked'}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex items-center justify-end gap-2">
                      <IconButton
                        label={`Edit ${user.fullName}`}
                        onClick={() => setDialog(user)}
                        data-testid={`customer-user-edit-${user.id}`}
                      >
                        <Pencil size={16} strokeWidth={2} aria-hidden="true" />
                      </IconButton>
                      <AccessSwitch user={user} />
                    </div>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </TableCard>
      {dialog ? (
        <CustomerUserDialog
          user={dialog === 'new' ? null : dialog}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </Page>
  );
}
