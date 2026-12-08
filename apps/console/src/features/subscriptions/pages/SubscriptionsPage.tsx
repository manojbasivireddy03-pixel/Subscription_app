import {
  EXPIRING_SOON_DAYS,
  EXPIRING_THIS_WEEK_DAYS,
  formatDate,
  PLAN_LABEL,
  type PlanKind,
  type Subscription,
  type SubscriptionCounts,
  type SubscriptionListQuery,
  type SubscriptionStatus,
} from '@fsm/contract';
import clsx from 'clsx';
import {
  Ban,
  CalendarClock,
  CalendarPlus,
  CircleAlert,
  CircleCheck,
  Cpu,
  Hourglass,
  Infinity as InfinityIcon,
  Layers,
  type LucideIcon,
  MonitorSmartphone,
  Plus,
  ReceiptText,
  Search,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { ActionMenu, type MenuItem } from '@/components/ui/Menu';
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
import { usePlans } from '@/features/plans/queries';
import { SaleDialog } from '@/features/sales/components/SaleDialog';
import { formatDay, formatInr, formatPhone, plural, todayDateOnly } from '@/lib/format';
import { SUBSCRIPTION_STATUS_LABEL } from '@/lib/labels';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { NewPurchaseDialog } from '../components/NewPurchaseDialog';
import { CancelDialog, ExtendDialog, LifetimeDialog } from '../components/SubscriptionActions';
import { useSubscriptions } from '../queries';

const PAGE_SIZE = 25;
const COLUMNS = 6;

/** Which rows the list shows; the summary cards and the "Show" menu both set it. */
type View = 'all' | 'week' | 'month' | SubscriptionStatus;

const VIEW_LABEL: Record<View, string> = {
  all: 'Every status',
  week: `Ending in the next ${EXPIRING_THIS_WEEK_DAYS} days`,
  month: `Ending in the next ${EXPIRING_SOON_DAYS} days`,
  ACTIVE: 'Active',
  PENDING_INSTALL: 'Waiting for installation',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

function viewQuery(view: View): Partial<SubscriptionListQuery> {
  if (view === 'all') return {};
  if (view === 'week') return { expiringWithinDays: EXPIRING_THIS_WEEK_DAYS };
  if (view === 'month') return { expiringWithinDays: EXPIRING_SOON_DAYS };
  return { status: view };
}

type Tone = 'danger' | 'warning' | 'success' | 'info';

const TONE: Record<Tone, { bar: string; icon: string; ring: string }> = {
  danger: { bar: 'bg-danger', icon: 'bg-danger-soft text-danger', ring: 'ring-danger/40' },
  warning: { bar: 'bg-warning', icon: 'bg-warning-soft text-warning', ring: 'ring-warning/40' },
  success: { bar: 'bg-success', icon: 'bg-success-soft text-success', ring: 'ring-success/40' },
  info: { bar: 'bg-info', icon: 'bg-info-soft text-info', ring: 'ring-info/40' },
};

interface Stat {
  view: View;
  label: string;
  hint: string;
  tone: Tone;
  icon: LucideIcon;
  count: (c: SubscriptionCounts) => number;
}

const STATS: Stat[] = [
  {
    view: 'EXPIRED',
    label: 'Expired',
    hint: 'Ended, not renewed yet.',
    tone: 'danger',
    icon: CircleAlert,
    count: (c) => c.expired,
  },
  {
    view: 'week',
    label: 'Expiring this week',
    hint: `Last day within ${EXPIRING_THIS_WEEK_DAYS} days.`,
    tone: 'warning',
    icon: Hourglass,
    count: (c) => c.expiringThisWeek,
  },
  {
    view: 'ACTIVE',
    label: 'Active',
    hint: 'Running now, lifetime included.',
    tone: 'success',
    icon: CircleCheck,
    count: (c) => c.active,
  },
  {
    view: 'PENDING_INSTALL',
    label: 'Waiting for installation',
    hint: 'Device plans start once fitted.',
    tone: 'info',
    icon: Wrench,
    count: (c) => c.pendingInstall,
  },
];

function StatCard({
  stat,
  value,
  selected,
  onSelect,
}: {
  stat: Stat;
  value: number | undefined;
  selected: boolean;
  onSelect: () => void;
}) {
  const tone = TONE[stat.tone];
  const Icon = stat.icon;
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      data-testid={`purchases-stat-${stat.view}`}
      className={clsx(
        'relative flex items-center gap-4 overflow-hidden rounded-card border bg-card py-4 pr-4 pl-5 text-left transition-shadow hover:shadow-md',
        selected ? `border-transparent ring-2 ${tone.ring}` : 'border-line',
      )}
    >
      <span aria-hidden="true" className={clsx('absolute inset-y-0 left-0 w-1', tone.bar)} />
      <span
        aria-hidden="true"
        className={clsx(
          'flex size-10 shrink-0 items-center justify-center rounded-full',
          tone.icon,
        )}
      >
        <Icon size={20} strokeWidth={2} />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-bold tracking-wide text-muted uppercase">
          {stat.label}
        </span>
        <span className="code-like block text-2xl leading-tight font-bold text-ink">
          {value ?? '–'}
        </span>
        <span className="block truncate text-[12px] text-muted">{stat.hint}</span>
      </span>
    </button>
  );
}

const KINDS: Array<{ kind: PlanKind | 'all'; label: string; icon: LucideIcon }> = [
  { kind: 'all', label: 'All', icon: Layers },
  { kind: 'SOFTWARE', label: 'Software', icon: MonitorSmartphone },
  { kind: 'DEVICE', label: 'Device', icon: Cpu },
];

/** Status badge with, underneath, what that means in days. */
function Cover({ s }: { s: Subscription }) {
  const status = SUBSCRIPTION_STATUS_LABEL[s.status];
  const today = todayDateOnly();
  let line: string;
  let tone = 'text-muted';
  if (s.status === 'CANCELLED') {
    line = s.cancelReason ?? 'Installation withdrawn';
  } else if (s.status === 'PENDING_INSTALL') {
    line = 'Starts once installed';
  } else if (s.startsOn && s.startsOn > today) {
    line = `Starts ${formatDate(s.startsOn)}`;
  } else if (s.daysLeft === null) {
    line = 'Lifetime, never ends';
  } else if (s.daysLeft < 0) {
    line = `Ended ${plural(-s.daysLeft, 'day')} ago`;
    tone = 'text-danger font-semibold';
  } else if (s.daysLeft === 0) {
    line = 'Last day today';
    tone = 'text-warning font-semibold';
  } else {
    line = `${plural(s.daysLeft, 'day')} left`;
    if (s.daysLeft <= EXPIRING_SOON_DAYS) tone = 'text-warning font-semibold';
  }
  return (
    <>
      <Badge tone={status.tone}>
        {s.status === 'ACTIVE' && !s.endsOn ? 'Active · Lifetime' : status.label}
      </Badge>
      <span
        className={clsx('mt-1 block max-w-56 truncate text-[13px]', tone)}
        title={s.status === 'CANCELLED' ? (s.cancelReason ?? undefined) : undefined}
      >
        {line}
      </span>
    </>
  );
}

type Action = { kind: 'extend' | 'lifetime' | 'cancel'; subscription: Subscription };

/**
 * Every plan a customer has bought, for renewals: issue new software plans, extend end dates,
 * convert to lifetime and cancel. Admins only.
 */
export function SubscriptionsPage() {
  useDocumentTitle('Purchases & renewals');
  const navigate = useNavigate();
  const [kind, setKind] = useState<PlanKind | 'all'>('all');
  const [view, setView] = useState<View>('all');
  const [search, setSearch] = useState('');
  const [planId, setPlanId] = useState('');
  const [page, setPage] = useState(1);
  const [buying, setBuying] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [saleId, setSaleId] = useState<number | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  const plans = usePlans();

  const query: SubscriptionListQuery = {
    page,
    pageSize: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(planId ? { planId } : {}),
    ...(kind !== 'all' ? { kind } : {}),
    ...viewQuery(view),
  };
  const list = useSubscriptions(query);
  const items = list.data?.items ?? [];
  const counts = list.data?.counts;
  const filtered = Boolean(q || planId || view !== 'all' || kind !== 'all');
  const stats = kind === 'SOFTWARE' ? STATS.filter((s) => s.view !== 'PENDING_INSTALL') : STATS;
  const planOptions = (plans.data ?? []).filter((p) => kind === 'all' || p.kind === kind);

  const reset = (apply: () => void) => {
    apply();
    setPage(1);
  };

  const actionsFor = (s: Subscription): MenuItem[] => {
    const items: MenuItem[] = [];
    const live = s.status === 'ACTIVE' || s.status === 'EXPIRED';
    if (live && s.endsOn) {
      items.push(
        {
          label: s.status === 'EXPIRED' ? 'Renew' : 'Extend end date',
          hint: 'Add days, weeks or years of cover.',
          icon: CalendarPlus,
          onSelect: () => setAction({ kind: 'extend', subscription: s }),
          testId: 'action-extend',
        },
        {
          label: 'Convert to lifetime',
          hint: 'Remove the end date for good.',
          icon: InfinityIcon,
          onSelect: () => setAction({ kind: 'lifetime', subscription: s }),
          testId: 'action-lifetime',
        },
      );
    }
    if (s.status === 'PENDING_INSTALL' && s.ticketId) {
      items.push({
        label: 'Open installation ticket',
        hint: 'The plan starts when this is approved.',
        icon: Wrench,
        onSelect: () => navigate(`/tickets/${s.ticketId}`),
        testId: 'action-ticket',
      });
    }
    items.push({
      label: 'View sale and payment',
      hint: `Sale ${s.saleId}: bill, GST and payment status.`,
      icon: ReceiptText,
      onSelect: () => setSaleId(s.saleId),
      testId: 'action-sale',
    });
    if (s.status === 'ACTIVE') {
      items.push({
        label: 'Cancel subscription',
        hint: 'Stops cover today. Needs a reason.',
        icon: Ban,
        tone: 'danger',
        onSelect: () => setAction({ kind: 'cancel', subscription: s }),
        testId: 'action-cancel',
      });
    }
    return items;
  };

  return (
    <Page
      fill
      testId="subscriptions-page"
      title="Purchases & renewals"
      description="Issue new plans, extend expiry dates, convert customers to lifetime, and cancel when needed."
      actions={
        <Button
          variant="primary"
          icon={<Plus size={16} strokeWidth={2.25} aria-hidden="true" />}
          onClick={() => setBuying(true)}
          data-testid="purchase-new"
        >
          New purchase
        </Button>
      }
      toolbar={
        <div className="space-y-4">
          <div
            className={clsx(
              'grid gap-3',
              stats.length === 4 ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-3',
            )}
          >
            {stats.map((stat) => (
              <StatCard
                key={stat.view}
                stat={stat}
                value={counts ? stat.count(counts) : undefined}
                selected={view === stat.view}
                onSelect={() => reset(() => setView(view === stat.view ? 'all' : stat.view))}
              />
            ))}
          </div>

          <div
            className="flex flex-wrap items-end gap-2.5"
            role="search"
            aria-label="Filter purchases"
          >
            <div
              className="inline-flex h-10 rounded-control border border-line bg-sunken p-1"
              role="tablist"
              aria-label="Plan type"
            >
              {KINDS.map((item) => {
                const selected = kind === item.kind;
                const Icon = item.icon;
                return (
                  <button
                    key={item.kind}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() =>
                      reset(() => {
                        setKind(item.kind);
                        setPlanId('');
                        if (item.kind === 'SOFTWARE' && view === 'PENDING_INSTALL') setView('all');
                      })
                    }
                    data-testid={`purchases-kind-${item.kind}`}
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-semibold transition-colors',
                      selected ? 'bg-card text-ink shadow-sm' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    <Icon size={15} strokeWidth={2} aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <TextField
              label="Search purchases"
              hideLabel
              type="search"
              placeholder="Customer, phone, plan or vehicle"
              value={search}
              onChange={(event) => reset(() => setSearch(event.target.value))}
              leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
              wrapperClassName="min-w-56 flex-1 basis-56 max-w-80"
              data-testid="subscriptions-search"
            />
            <SelectField
              label="Show"
              hideLabel
              value={view}
              onChange={(event) => reset(() => setView(event.target.value as View))}
              wrapperClassName="w-60"
              data-testid="subscriptions-view"
            >
              {(Object.keys(VIEW_LABEL) as View[])
                .filter((v) => !(kind === 'SOFTWARE' && v === 'PENDING_INSTALL'))
                .map((v) => (
                  <option key={v} value={v}>
                    {VIEW_LABEL[v]}
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Plan"
              hideLabel
              value={planId}
              onChange={(event) => reset(() => setPlanId(event.target.value))}
              wrapperClassName="w-52"
              data-testid="subscriptions-plan"
            >
              <option value="">All plans</option>
              {planOptions.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </SelectField>
            {filtered ? (
              <Button
                variant="ghost"
                onClick={() =>
                  reset(() => {
                    setKind('all');
                    setView('all');
                    setSearch('');
                    setPlanId('');
                  })
                }
                data-testid="subscriptions-clear"
              >
                Clear filters
              </Button>
            ) : null}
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
              noun="purchases"
            />
          ) : undefined
        }
      >
        <Table
          aria-label="Purchases"
          aria-busy={list.isFetching}
          className="min-w-[980px]"
          data-testid="subscriptions-table"
        >
          <thead>
            <tr>
              <Th>Purchased</Th>
              <Th>Customer</Th>
              <Th>Plan</Th>
              <Th className="text-right">Price</Th>
              <Th>Status</Th>
              <Th className="w-20 text-right">Actions</Th>
            </tr>
          </thead>
          <tbody className={list.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            {list.isPending ? (
              <SkeletonRows columns={COLUMNS} rows={8} />
            ) : list.isError ? (
              <TableMessage columns={COLUMNS}>
                <ErrorState
                  error={list.error}
                  title="Could not load purchases"
                  onRetry={() => void list.refetch()}
                />
              </TableMessage>
            ) : items.length === 0 ? (
              <TableMessage columns={COLUMNS}>
                <EmptyState
                  icon={CalendarClock}
                  title={filtered ? 'Nothing matches' : 'No purchases yet'}
                  description={
                    filtered
                      ? 'Try another filter, or clear them.'
                      : 'Activate a software plan with New purchase, or sell a device plan under Sales.'
                  }
                />
              </TableMessage>
            ) : (
              items.map((s) => (
                <tr key={s.id} className={rowClass()} data-testid={`subscription-row-${s.id}`}>
                  <Td className="whitespace-nowrap">
                    <span className="font-semibold text-ink">{formatDay(s.createdAt)}</span>
                    <span className="block text-[13px] text-muted">
                      {s.status === 'CANCELLED'
                        ? `Sale ${s.saleId}`
                        : s.endsOn
                          ? `${s.status === 'EXPIRED' ? 'Ended' : 'Ends'} ${formatDate(s.endsOn)}`
                          : s.status === 'ACTIVE'
                            ? 'No end date'
                            : `Sale ${s.saleId}`}
                    </span>
                  </Td>
                  <Td>
                    <span className="font-semibold text-ink">{s.customerName}</span>
                    <span className="code-like block text-[13px] text-muted">
                      {formatPhone(s.customerPhone)}
                    </span>
                  </Td>
                  <Td>
                    <span className="font-semibold text-ink">{s.planName}</span>
                    <span className="flex items-center gap-1.5 text-[13px] text-muted">
                      {s.planKind === 'SOFTWARE' ? (
                        <>
                          <MonitorSmartphone size={13} strokeWidth={2} aria-hidden="true" />
                          Software
                        </>
                      ) : (
                        <>
                          <Cpu size={13} strokeWidth={2} aria-hidden="true" />
                          {s.hardware ? PLAN_LABEL[s.hardware] : 'Device'}
                          {s.vehicleNumber ? (
                            <span className="code-like text-ink-soft">· {s.vehicleNumber}</span>
                          ) : null}
                        </>
                      )}
                    </span>
                  </Td>
                  <Td className="code-like text-right font-semibold whitespace-nowrap text-ink">
                    {formatInr(s.price)}
                  </Td>
                  <Td>
                    <Cover s={s} />
                  </Td>
                  <Td className="text-right">
                    <ActionMenu
                      label={`Actions for ${s.customerName}, ${s.planName}`}
                      items={actionsFor(s)}
                      testId={`subscription-actions-${s.id}`}
                    />
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </TableCard>

      {buying ? <NewPurchaseDialog onClose={() => setBuying(false)} /> : null}
      {action?.kind === 'extend' ? (
        <ExtendDialog subscription={action.subscription} onClose={() => setAction(null)} />
      ) : null}
      {action?.kind === 'lifetime' ? (
        <LifetimeDialog subscription={action.subscription} onClose={() => setAction(null)} />
      ) : null}
      {action?.kind === 'cancel' ? (
        <CancelDialog subscription={action.subscription} onClose={() => setAction(null)} />
      ) : null}
      {saleId !== null ? <SaleDialog saleId={saleId} onClose={() => setSaleId(null)} /> : null}
    </Page>
  );
}
