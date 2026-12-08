import { PLAN_LABEL, RENEWAL_PERIOD_LABEL, type SubscriptionPlan } from '@fsm/contract';
import { formatInr, plural } from '@/lib/format';

/** 365 -> "365 days (about 1 year)"; whole months and years are named when they fit. */
export function describeValidity(days: number): string {
  if (days % 365 === 0) return `${plural(days / 365, 'year')}`;
  if (days === 30 || days === 31) return '1 month';
  if (days % 30 === 0 && days < 365) return `${days / 30} months`;
  if (days >= 28) {
    const months = Math.round(days / 30.4);
    return `${plural(days, 'day')} (about ${plural(months, 'month')})`;
  }
  return plural(days, 'day');
}

/** "Valid for 1 year" or "Lifetime, never expires". */
export function validityLine(plan: SubscriptionPlan): string {
  if (plan.lifetime || plan.validityDays === null) return 'Lifetime access, never expires';
  return `Valid for ${describeValidity(plan.validityDays)}`;
}

/** What the plan gives the customer, one line each, for the plan card. */
export function inclusions(plan: SubscriptionPlan): Array<{ label: string; value: string }> {
  if (plan.kind === 'DEVICE') {
    return [
      { label: 'Hardware', value: plan.hardware ? PLAN_LABEL[plan.hardware] : 'Not set' },
      {
        label: 'Installation',
        value: plan.installationCharge
          ? `${formatInr(plan.installationCharge)} per vehicle`
          : 'Free',
      },
      ...(plan.lifetime
        ? []
        : [{ label: 'Renewal', value: formatInr(plan.renewalPrice ?? plan.price) }]),
    ];
  }
  return [
    { label: 'Users', value: plan.maxUsers === null ? 'Not set' : plural(plan.maxUsers, 'user') },
    ...(plan.ewayFetchLimitPerTruck === null
      ? []
      : [
          {
            label: 'E-way bills',
            value: `${plan.ewayFetchLimitPerTruck} per truck${plan.ewayRenewalPeriod ? `, ${RENEWAL_PERIOD_LABEL[plan.ewayRenewalPeriod].toLowerCase()}` : ''}`,
          },
        ]),
    ...(plan.gstFilingsQuota === null
      ? []
      : [{ label: 'GST filings', value: plural(plan.gstFilingsQuota, 'filing') }]),
    ...(plan.lifetime
      ? []
      : [{ label: 'Renewal', value: formatInr(plan.renewalPrice ?? plan.price) }]),
  ];
}
