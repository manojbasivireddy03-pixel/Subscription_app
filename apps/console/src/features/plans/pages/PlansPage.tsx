import type { PlanKind, SubscriptionPlan } from '@fsm/contract';
import clsx from 'clsx';
import { Check, Copy, Cpu, MonitorSmartphone, Pencil, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Page } from '@/components/ui/Page';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatInr, plural } from '@/lib/format';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { PlanDialog, type PlanDialogMode } from '../components/PlanDialog';
import { inclusions, validityLine } from '../lib/planText';
import { usePlans, useUpdatePlan } from '../queries';

const TABS: Array<{ kind: PlanKind; label: string; empty: string }> = [
  {
    kind: 'DEVICE',
    label: 'Device plans',
    empty: 'Device plans fit hardware such as GPS trackers, fuel sensors and dashcams on vehicles.',
  },
  {
    kind: 'SOFTWARE',
    label: 'Software plans',
    empty: 'Software plans give a customer users plus E-way bill and GST filing limits.',
  },
];

/** On sale / not on sale, straight from the card. */
function SaleSwitch({ plan }: { plan: SubscriptionPlan }) {
  const update = useUpdatePlan();
  const toggle = (active: boolean) =>
    update.mutate(
      { id: plan.id, body: { active } },
      {
        onSuccess: (saved) =>
          toast.success(
            saved.active ? `${saved.name} is on sale again.` : `${saved.name} is no longer sold.`,
          ),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-ink-soft">
      {plan.active ? 'On sale' : 'Not on sale'}
      <input
        type="checkbox"
        role="switch"
        checked={plan.active}
        disabled={update.isPending}
        onChange={(event) => toggle(event.target.checked)}
        aria-label={`${plan.name} available for sale`}
        data-testid={`plan-toggle-${plan.id}`}
        className="relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-faint transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:shadow-card before:transition-transform checked:bg-brand-600 checked:before:translate-x-5 disabled:cursor-wait"
      />
    </label>
  );
}

function PlanCard({
  plan,
  onEdit,
  onCopy,
}: {
  plan: SubscriptionPlan;
  onEdit: () => void;
  onCopy: () => void;
}) {
  return (
    <article
      className={clsx(
        'flex flex-col rounded-card border border-line bg-card shadow-card transition-shadow hover:shadow-md',
        !plan.active && 'opacity-75',
      )}
      data-testid={`plan-card-${plan.id}`}
    >
      <div className="flex-1 px-5 pt-5 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg leading-snug font-bold text-ink">{plan.name}</h2>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Badge tone={plan.active ? 'success' : 'neutral'}>
                {plan.active ? 'Active' : 'Inactive'}
              </Badge>
              {plan.lifetime ? <Badge tone="info">Lifetime</Badge> : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="code-like text-2xl font-bold text-brand-600">{formatInr(plan.price)}</p>
            {plan.kind === 'DEVICE' ? <p className="text-xs text-muted">per vehicle</p> : null}
          </div>
        </div>

        <p className="mt-3 text-[13px] text-muted">{validityLine(plan)}</p>
        {plan.description ? (
          <p className="mt-1 line-clamp-2 text-[13px] text-ink-soft">{plan.description}</p>
        ) : null}

        <div className="mt-4 border-t border-line pt-3">
          <p className="text-[13px] font-bold text-ink">What's included</p>
          <ul className="mt-2 space-y-1.5">
            {inclusions(plan).map((item) => (
              <li key={item.label} className="flex items-start gap-2 text-[13px]">
                <Check
                  size={15}
                  strokeWidth={2.5}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-success"
                />
                <span className="text-ink-soft">
                  {item.label}: <span className="font-semibold text-ink">{item.value}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-t border-line px-4 py-3">
        <IconButton
          label={`Edit ${plan.name}`}
          onClick={onEdit}
          data-testid={`plan-edit-${plan.id}`}
        >
          <Pencil size={16} strokeWidth={2} aria-hidden="true" />
        </IconButton>
        <IconButton
          label={`Copy ${plan.name} into a new plan`}
          onClick={onCopy}
          data-testid={`plan-copy-${plan.id}`}
        >
          <Copy size={16} strokeWidth={2} aria-hidden="true" />
        </IconButton>
        <span className="ml-1 text-xs text-muted">
          {plan.subscriptionCount > 0
            ? `${plural(plan.subscriptionCount, 'subscription')} sold`
            : 'Not sold yet'}
        </span>
        <span className="ml-auto">
          <SaleSwitch plan={plan} />
        </span>
      </div>
    </article>
  );
}

/** The plans sales can sell, as cards, split into device and software plans. Admins only. */
export function PlansPage() {
  useDocumentTitle('Subscription plans');
  const plans = usePlans();
  const [tab, setTab] = useState<PlanKind>('DEVICE');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<PlanDialogMode | null>(null);

  const all = plans.data ?? [];
  const term = search.trim().toLowerCase();
  const shown = all.filter(
    (plan) => plan.kind === tab && (!term || plan.name.toLowerCase().includes(term)),
  );
  const current = TABS.find((t) => t.kind === tab) ?? TABS[0]!;

  return (
    <Page
      testId="plans-page"
      title="Subscription plans"
      description="Create and manage the plans sales can sell: price, validity and what each plan includes."
      actions={
        <Button
          variant="primary"
          onClick={() => setDialog({ kind: 'create', planKind: tab })}
          icon={<Plus size={16} strokeWidth={2} aria-hidden="true" />}
          data-testid="add-plan"
        >
          Create plan
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2" role="tablist" aria-label="Plan types">
            {TABS.map((item) => {
              const selected = item.kind === tab;
              const count = all.filter((plan) => plan.kind === item.kind).length;
              const Icon = item.kind === 'DEVICE' ? Cpu : MonitorSmartphone;
              return (
                <button
                  key={item.kind}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setTab(item.kind)}
                  data-testid={`plans-tab-${item.kind}`}
                  className={clsx(
                    'inline-flex h-10 items-center gap-2 rounded-control border px-4 text-sm font-semibold transition-colors',
                    selected
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-line bg-card text-ink-soft hover:text-ink',
                  )}
                >
                  <Icon size={16} strokeWidth={2} aria-hidden="true" />
                  {item.label}
                  {plans.data ? (
                    <span className={selected ? 'text-white/80' : 'text-muted'}>({count})</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <TextField
            label="Search plans"
            hideLabel
            type="search"
            placeholder="Search by plan name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
            wrapperClassName="w-72"
            data-testid="plans-search"
          />
        </div>
      }
    >
      {plans.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 rounded-card" />
          ))}
        </div>
      ) : plans.isError ? (
        <ErrorState
          error={plans.error}
          title="Could not load plans"
          onRetry={() => void plans.refetch()}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={tab === 'DEVICE' ? Cpu : MonitorSmartphone}
          title={term ? 'No plan matches' : `No ${current.label.toLowerCase()} yet`}
          description={term ? 'Try another name.' : current.empty}
          action={
            term ? undefined : (
              <Button
                variant="primary"
                onClick={() => setDialog({ kind: 'create', planKind: tab })}
              >
                Create plan
              </Button>
            )
          }
        />
      ) : (
        <div
          className="grid gap-4 pb-8 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
          data-testid="plans-grid"
        >
          {shown.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              onEdit={() => setDialog({ kind: 'edit', plan })}
              onCopy={() => setDialog({ kind: 'copy', plan })}
            />
          ))}
        </div>
      )}
      {dialog ? (
        <PlanDialog
          mode={dialog}
          onClose={() => setDialog(null)}
          onSaved={(saved) => setTab(saved.kind)}
        />
      ) : null}
    </Page>
  );
}
