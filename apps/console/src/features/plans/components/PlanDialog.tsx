import {
  CreatePlanBody,
  Plan,
  PLAN_LABEL,
  type PlanKind,
  RENEWAL_PERIOD_LABEL,
  RenewalPeriod,
  type SubscriptionPlan,
} from '@fsm/contract';
import clsx from 'clsx';
import { type FormEvent, type ReactNode, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, SwitchField, TextAreaField, TextField } from '@/components/ui/Field';
import { RadioCards } from '@/components/ui/RadioCards';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { formatInr } from '@/lib/format';
import { describeValidity } from '../lib/planText';
import { useCreatePlan, useUpdatePlan } from '../queries';

const LABELS = {
  name: 'Plan name',
  kind: 'Plan type',
  price: 'Price',
  validityDays: 'Validity (days)',
  renewalPrice: 'Renewal price',
  description: 'Description',
  hardware: 'Hardware',
  installationCharge: 'Installation charge',
  maxUsers: 'Users allowed',
  ewayFetchLimitPerTruck: 'E-way bills per truck',
  ewayRenewalPeriod: 'E-way bill limit resets',
  gstFilingsQuota: 'GST filings included',
};

const VALIDITY_PRESETS = [
  { days: 30, label: '1 month' },
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' },
];

interface Values {
  kind: PlanKind;
  name: string;
  price: string;
  description: string;
  lifetime: boolean;
  validityDays: string;
  renewalPrice: string;
  hardware: Plan | '';
  installationCharge: string;
  maxUsers: string;
  ewayFetchLimitPerTruck: string;
  ewayRenewalPeriod: RenewalPeriod;
  gstFilingsQuota: string;
  active: boolean;
}

const text = (value: number | null | undefined): string => (value == null ? '' : String(value));

function initialValues(plan: SubscriptionPlan | null, copy: boolean, kind: PlanKind): Values {
  if (!plan) {
    return {
      kind,
      name: '',
      price: '',
      description: '',
      lifetime: false,
      validityDays: '365',
      renewalPrice: '',
      hardware: '',
      installationCharge: '0',
      maxUsers: '5',
      ewayFetchLimitPerTruck: '',
      ewayRenewalPeriod: 'MONTHLY',
      gstFilingsQuota: '',
      active: true,
    };
  }
  return {
    kind: plan.kind,
    name: copy ? `${plan.name} (copy)` : plan.name,
    price: String(plan.price),
    description: plan.description ?? '',
    lifetime: plan.lifetime,
    validityDays: text(plan.validityDays) || '365',
    renewalPrice: text(plan.renewalPrice),
    hardware: plan.hardware ?? '',
    installationCharge: String(plan.installationCharge),
    maxUsers: text(plan.maxUsers) || '5',
    ewayFetchLimitPerTruck: text(plan.ewayFetchLimitPerTruck),
    ewayRenewalPeriod: plan.ewayRenewalPeriod ?? 'MONTHLY',
    gstFilingsQuota: text(plan.gstFilingsQuota),
    active: copy ? true : plan.active,
  };
}

/** Blank optional numbers are left out; fields of the other plan type are not sent. */
function toBody(values: Values) {
  const optional = (value: string) => (value.trim() ? value : undefined);
  const device = values.kind === 'DEVICE';
  return {
    kind: values.kind,
    name: values.name,
    price: values.price,
    description: values.description,
    lifetime: values.lifetime,
    ...(values.lifetime
      ? {}
      : {
          validityDays: optional(values.validityDays),
          renewalPrice: optional(values.renewalPrice),
        }),
    ...(device
      ? {
          hardware: values.hardware || undefined,
          installationCharge: values.installationCharge || '0',
        }
      : {
          maxUsers: optional(values.maxUsers),
          ewayFetchLimitPerTruck: optional(values.ewayFetchLimitPerTruck),
          ewayRenewalPeriod: optional(values.ewayFetchLimitPerTruck)
            ? values.ewayRenewalPeriod
            : undefined,
          gstFilingsQuota: optional(values.gstFilingsQuota),
        }),
    active: values.active,
  };
}

function Section({
  step,
  title,
  description,
  children,
}: {
  step: number;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div className="mb-3 flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-600"
        >
          {step}
        </span>
        <div>
          <h3 className="text-sm font-bold text-ink">{title}</h3>
          {description ? <p className="text-[13px] text-muted">{description}</p> : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 pl-9">{children}</div>
    </section>
  );
}

export type PlanDialogMode =
  | { kind: 'create'; planKind: PlanKind }
  | { kind: 'edit'; plan: SubscriptionPlan }
  | { kind: 'copy'; plan: SubscriptionPlan };

/** Create a subscription plan, change one, or start a new one from a copy. */
export function PlanDialog({
  mode,
  onClose,
  onSaved,
}: {
  mode: PlanDialogMode;
  onClose: () => void;
  /** Called with the saved plan, e.g. to show the tab it belongs to. */
  onSaved?: (plan: SubscriptionPlan) => void;
}) {
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const editing = mode.kind === 'edit' ? mode.plan : null;
  const mutation = editing ? update : create;
  const formRef = useRef<HTMLFormElement | null>(null);
  const [values, setValues] = useState<Values>(() =>
    initialValues(
      mode.kind === 'create' ? null : mode.plan,
      mode.kind === 'copy',
      mode.kind === 'create' ? mode.planKind : mode.plan.kind,
    ),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const sold = (editing?.subscriptionCount ?? 0) > 0;
  const device = values.kind === 'DEVICE';

  const set = <K extends keyof Values>(name: K, value: Values[K]) => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      const { [name]: _cleared, ...rest } = previous;
      return rest;
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    formRef.current = event.currentTarget;
    const body = toBody(values);
    const parsed = CreatePlanBody.safeParse(body);
    if (!parsed.success) {
      const next = zodFieldErrors(parsed.error, body, LABELS);
      setErrors(next);
      focusFirstError(formRef.current, next);
      return;
    }
    setErrors({});
    const onError = (error: unknown) => {
      const next = serverFieldErrors(error);
      setErrors(next);
      focusFirstError(formRef.current, next);
    };
    const onSuccess = (saved: SubscriptionPlan) => {
      toast.success(
        editing
          ? `${saved.name} saved.`
          : `${saved.name} created.${saved.active ? ' Sales can sell it now.' : ''}`,
      );
      onSaved?.(saved);
      onClose();
    };
    if (editing) {
      // A blank optional number clears it, so send nulls rather than leaving fields out.
      const data = parsed.data;
      update.mutate(
        {
          id: editing.id,
          body: {
            ...data,
            description: data.description ?? '',
            validityDays: data.validityDays ?? null,
            renewalPrice: data.renewalPrice ?? null,
            hardware: data.hardware ?? null,
            maxUsers: data.maxUsers ?? null,
            ewayFetchLimitPerTruck: data.ewayFetchLimitPerTruck ?? null,
            ewayRenewalPeriod: data.ewayRenewalPeriod ?? null,
            gstFilingsQuota: data.gstFilingsQuota ?? null,
          },
        },
        { onSuccess, onError },
      );
    } else {
      create.mutate(parsed.data, { onSuccess, onError });
    }
  };

  const price = Number(values.price) || 0;
  const install = Number(values.installationCharge) || 0;
  const days = Number(values.validityDays) || 0;
  const hasFieldErrors = Object.keys(errors).length > 0;
  const title =
    mode.kind === 'edit'
      ? `Edit ${mode.plan.name}`
      : mode.kind === 'copy'
        ? 'Copy plan'
        : 'Create subscription plan';

  return (
    <Dialog
      title={title}
      description={
        mode.kind === 'copy'
          ? `Starts from ${mode.plan.name}. Change what is different and save it as a new plan.`
          : 'Set what the customer gets, for how long and at what price.'
      }
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      testId="plan-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={mutation.isPending}
            data-testid="plan-submit"
          >
            {editing ? 'Save changes' : 'Create plan'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {mutation.isError && !hasFieldErrors ? (
          <Notice tone="danger" role="alert">
            {errorMessage(mutation.error)}
          </Notice>
        ) : null}

        <Section step={1} title="Plan type">
          <div className="col-span-2">
            {sold ? (
              <Notice tone="info">
                This is a {device ? 'device' : 'software'} plan. Customers have bought it, so its
                type and hardware stay as they are. To sell something different, create a new plan.
              </Notice>
            ) : (
              <RadioCards
                legend="What does the customer buy?"
                name="kind"
                value={values.kind}
                onChange={(kind) => set('kind', kind)}
                testId="plan-kind"
                options={[
                  {
                    value: 'DEVICE',
                    label: 'Device plan',
                    description:
                      'Hardware fitted on vehicles, priced per vehicle. Starts when the installation is approved.',
                  },
                  {
                    value: 'SOFTWARE',
                    label: 'Software plan',
                    description:
                      'Software access with users, E-way bill and GST limits. Starts as soon as it is sold.',
                  },
                ]}
              />
            )}
          </div>
        </Section>

        <Section step={2} title="Name and price">
          <TextField
            label={LABELS.name}
            name="name"
            value={values.name}
            onChange={(event) => set('name', event.target.value)}
            error={errors.name}
            placeholder={device ? 'e.g. AIS-140 Tracker, 1 year' : 'e.g. ERP Premium'}
            hint="Sales pick the plan by this name, so make it clear."
            autoComplete="off"
            data-autofocus
            wrapperClassName="col-span-2 sm:col-span-1"
            data-testid="plan-name"
          />
          <TextField
            label={device ? 'Price per vehicle' : LABELS.price}
            name="price"
            type="number"
            inputMode="numeric"
            min={0}
            leading="₹"
            value={values.price}
            onChange={(event) => set('price', event.target.value)}
            error={errors.price}
            hint={
              device
                ? 'For the subscription, without the installation charge.'
                : 'What the customer pays for the plan.'
            }
            codeLike
            wrapperClassName="col-span-2 sm:col-span-1"
            data-testid="plan-price"
          />
          <TextAreaField
            label={LABELS.description}
            name="description"
            optional
            value={values.description}
            onChange={(event) => set('description', event.target.value)}
            error={errors.description}
            placeholder="A line about who the plan is for, shown on the plan card"
            maxLength={500}
            rows={2}
            wrapperClassName="col-span-2"
            data-testid="plan-description"
          />
        </Section>

        <Section step={3} title="How long it lasts">
          <SwitchField
            label="Lifetime plan"
            name="lifetime"
            description="Paid once and never expires. No validity and no renewals."
            checked={values.lifetime}
            onChange={(event) => set('lifetime', event.target.checked)}
            className="col-span-2"
            data-testid="plan-lifetime"
          />
          {values.lifetime ? null : (
            <>
              <div className="col-span-2 sm:col-span-1">
                <TextField
                  label={LABELS.validityDays}
                  name="validityDays"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={3650}
                  value={values.validityDays}
                  onChange={(event) => set('validityDays', event.target.value)}
                  error={errors.validityDays}
                  hint={
                    days > 0
                      ? `${describeValidity(days)}, counted from the day it starts.`
                      : 'Counted from the day the subscription starts.'
                  }
                  codeLike
                  data-testid="plan-validity"
                />
                <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Common validities">
                  {VALIDITY_PRESETS.map((preset) => (
                    <button
                      key={preset.days}
                      type="button"
                      onClick={() => set('validityDays', String(preset.days))}
                      className={clsx(
                        'h-7 rounded-full border px-2.5 text-xs font-semibold transition-colors',
                        days === preset.days
                          ? 'border-brand-600 bg-brand-50 text-brand-600'
                          : 'border-line bg-card text-ink-soft hover:text-ink',
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <TextField
                label={LABELS.renewalPrice}
                name="renewalPrice"
                type="number"
                inputMode="numeric"
                min={0}
                leading="₹"
                optional
                value={values.renewalPrice}
                onChange={(event) => set('renewalPrice', event.target.value)}
                error={errors.renewalPrice}
                hint={
                  price
                    ? `Leave empty to renew at ${formatInr(price)}.`
                    : 'Leave empty to renew at the plan price.'
                }
                codeLike
                wrapperClassName="col-span-2 sm:col-span-1"
                data-testid="plan-renewal"
              />
            </>
          )}
        </Section>

        {device ? (
          <Section
            step={4}
            title="Hardware"
            description="Each vehicle sold on this plan gets an installation ticket for this hardware."
          >
            <SelectField
              label={LABELS.hardware}
              name="hardware"
              value={values.hardware}
              onChange={(event) => set('hardware', Plan.safeParse(event.target.value).data ?? '')}
              error={errors.hardware}
              disabled={sold}
              hint="Decides which installation steps the technician follows."
              wrapperClassName="col-span-2 sm:col-span-1"
              data-testid="plan-hardware"
            >
              <option value="">Choose hardware</option>
              {Plan.options.map((option) => (
                <option key={option} value={option}>
                  {PLAN_LABEL[option]}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Installation charge per vehicle"
              name="installationCharge"
              type="number"
              inputMode="numeric"
              min={0}
              leading="₹"
              value={values.installationCharge}
              onChange={(event) => set('installationCharge', event.target.value)}
              error={errors.installationCharge}
              hint={
                price || install
                  ? `Customer pays ${formatInr(price + install)} per vehicle in all.`
                  : 'One-off fitting charge. Enter 0 if fitting is free.'
              }
              codeLike
              wrapperClassName="col-span-2 sm:col-span-1"
              data-testid="plan-installation"
            />
          </Section>
        ) : (
          <Section
            step={4}
            title="Usage limits"
            description="What the customer's account can do. Leave a limit empty if the plan does not include it."
          >
            <TextField
              label={LABELS.maxUsers}
              name="maxUsers"
              type="number"
              inputMode="numeric"
              min={1}
              value={values.maxUsers}
              onChange={(event) => set('maxUsers', event.target.value)}
              error={errors.maxUsers}
              hint="People who can sign in to the customer's account."
              codeLike
              data-testid="plan-max-users"
            />
            <TextField
              label={LABELS.gstFilingsQuota}
              name="gstFilingsQuota"
              type="number"
              inputMode="numeric"
              min={0}
              optional
              value={values.gstFilingsQuota}
              onChange={(event) => set('gstFilingsQuota', event.target.value)}
              error={errors.gstFilingsQuota}
              hint="GST returns the customer can file in the validity."
              codeLike
              data-testid="plan-gst"
            />
            <TextField
              label={LABELS.ewayFetchLimitPerTruck}
              name="ewayFetchLimitPerTruck"
              type="number"
              inputMode="numeric"
              min={0}
              optional
              value={values.ewayFetchLimitPerTruck}
              onChange={(event) => set('ewayFetchLimitPerTruck', event.target.value)}
              error={errors.ewayFetchLimitPerTruck}
              hint="E-way bills that can be fetched for each truck."
              codeLike
              data-testid="plan-eway"
            />
            <SelectField
              label={LABELS.ewayRenewalPeriod}
              name="ewayRenewalPeriod"
              value={values.ewayRenewalPeriod}
              onChange={(event) => {
                const period = RenewalPeriod.safeParse(event.target.value).data;
                if (period) set('ewayRenewalPeriod', period);
              }}
              error={errors.ewayRenewalPeriod}
              disabled={!values.ewayFetchLimitPerTruck.trim()}
              hint="When the E-way bill count starts again from zero."
              data-testid="plan-eway-period"
            >
              {RenewalPeriod.options.map((period) => (
                <option key={period} value={period}>
                  {RENEWAL_PERIOD_LABEL[period]}
                </option>
              ))}
            </SelectField>
          </Section>
        )}

        <Section step={5} title="Availability">
          <SwitchField
            label="Available for sale"
            name="active"
            description="Turn off to stop selling this plan. Customers who already have it keep it."
            checked={values.active}
            onChange={(event) => set('active', event.target.checked)}
            className="col-span-2"
            data-testid="plan-active"
          />
        </Section>
      </div>
    </Dialog>
  );
}
