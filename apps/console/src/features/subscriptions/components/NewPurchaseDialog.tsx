import {
  type Customer,
  formatDate,
  PaymentMode,
  PaymentStatus,
  type SubscriptionPlan,
} from '@fsm/contract';
import { ArrowRight, BadgeCheck } from 'lucide-react';
import { type FormEvent, type ReactNode, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, SwitchField, TextField } from '@/components/ui/Field';
import { RadioCards } from '@/components/ui/RadioCards';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { describeValidity } from '@/features/plans/lib/planText';
import { usePlans } from '@/features/plans/queries';
import { ExistingCustomerPicker } from '@/features/sales/components/CustomerPicker';
import { useCreateSale } from '@/features/sales/queries';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError } from '@/lib/forms';
import { addDaysTo, formatInr, plural, todayDateOnly } from '@/lib/format';
import { PAYMENT_MODE_LABEL } from '@/lib/labels';

/** CGST and SGST are each half of the 18% GST on software. */
const HALF_GST_RATE = 0.09;

interface Values {
  customer: Customer | null;
  planId: string;
  price: string;
  addGst: boolean;
  cgst: string;
  sgst: string;
  gstin: string;
  startsOn: string;
  paymentMode: PaymentMode;
  paymentStatus: PaymentStatus;
  paymentReference: string;
}

function Section({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint?: string;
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
          {hint ? <p className="text-[13px] text-muted">{hint}</p> : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 pl-9">{children}</div>
    </section>
  );
}

/** Whole rupees from a text field; NaN when it is not one. */
function rupees(text: string): number {
  if (text.trim() === '') return 0;
  const value = Number(text);
  return Number.isInteger(value) && value >= 0 ? value : Number.NaN;
}

const halfGst = (price: number) => (Number.isFinite(price) ? Math.round(price * HALF_GST_RATE) : 0);

function PlanSummary({ plan }: { plan: SubscriptionPlan }) {
  return (
    <div className="col-span-2 flex flex-wrap gap-x-6 gap-y-1 rounded-card border border-line bg-surface px-4 py-3 text-[13px]">
      <span>
        <span className="text-muted">List price </span>
        <span className="font-semibold text-ink">{formatInr(plan.price)}</span>
      </span>
      <span>
        <span className="text-muted">Lasts </span>
        <span className="font-semibold text-ink">
          {plan.lifetime || plan.validityDays === null
            ? 'Lifetime'
            : describeValidity(plan.validityDays)}
        </span>
      </span>
      {plan.maxUsers !== null ? (
        <span>
          <span className="text-muted">Users </span>
          <span className="font-semibold text-ink">{plan.maxUsers}</span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * Sell a software plan to a customer already on file, at an agreed price with GST, starting on
 * a chosen day. Device plans need vehicles and an installation visit, so they go through New sale.
 */
export function NewPurchaseDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateSale();
  const plans = usePlans({ activeOnly: true });
  const software = (plans.data ?? []).filter((plan) => plan.kind === 'SOFTWARE');
  const formRef = useRef<HTMLFormElement | null>(null);
  const [values, setValues] = useState<Values>({
    customer: null,
    planId: '',
    price: '',
    addGst: true,
    cgst: '',
    sgst: '',
    gstin: '',
    startsOn: todayDateOnly(),
    paymentMode: 'UPI',
    paymentStatus: 'PAID',
    paymentReference: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  const update = (patch: Partial<Values>) => {
    setValues((previous) => {
      const next = { ...previous, ...patch };
      // While GST is on, the two halves follow the price until edited by hand.
      if (next.addGst && ('price' in patch || 'addGst' in patch)) {
        const half = String(halfGst(rupees(next.price)));
        next.cgst = half;
        next.sgst = half;
      }
      if ('addGst' in patch && !next.addGst) {
        next.cgst = '';
        next.sgst = '';
      }
      return next;
    });
    setErrors((previous) => {
      const rest = { ...previous };
      for (const key of Object.keys(patch)) delete rest[key];
      if ('customer' in patch) {
        delete rest.customer;
        delete rest.customerId;
      }
      return rest;
    });
  };

  const plan = software.find((p) => p.id === values.planId) ?? null;
  const price = rupees(values.price);
  const cgst = rupees(values.cgst);
  const sgst = rupees(values.sgst);
  const total = price + cgst + sgst;
  const endsOn =
    plan && values.startsOn && plan.validityDays !== null && !plan.lifetime
      ? addDaysTo(values.startsOn, plan.validityDays - 1)
      : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    formRef.current = event.currentTarget;
    const next: FieldErrors = {};
    if (!values.customer) next.customerId = 'Choose the customer who is buying';
    if (!values.planId) next.planId = 'Choose a software plan';
    if (values.price.trim() === '' || Number.isNaN(price))
      next.price = 'Enter the price in whole rupees';
    if (Number.isNaN(cgst)) next.cgst = 'Enter whole rupees, or 0';
    if (Number.isNaN(sgst)) next.sgst = 'Enter whole rupees, or 0';
    if (!values.startsOn) next.startsOn = 'Choose the first day of cover';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      focusFirstError(formRef.current, next);
      return;
    }
    create.mutate(
      {
        customerId: values.customer?.id ?? '',
        planId: values.planId,
        vehicles: [],
        price,
        cgst,
        sgst,
        gstin: values.gstin,
        startsOn: values.startsOn,
        payment: {
          mode: values.paymentMode,
          status: values.paymentStatus,
          reference: values.paymentReference,
        },
      },
      {
        onSuccess: (sale) => {
          toast.success(`${sale.planName} activated for ${sale.customerName}.`);
          onClose();
        },
        onError: (failure) => {
          const fields = serverFieldErrors(failure);
          const mapped: FieldErrors = {
            ...fields,
            ...(fields['payment.reference']
              ? { paymentReference: fields['payment.reference'] }
              : {}),
          };
          setErrors(mapped);
          focusFirstError(formRef.current, mapped);
        },
      },
    );
  };

  const hasFieldErrors = Object.keys(errors).length > 0;

  return (
    <Dialog
      title="New subscription purchase"
      description="Activate a software plan for a customer. Set the price you agreed, the GST on the bill and the day the plan starts."
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      testId="purchase-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={create.isPending}
            icon={<BadgeCheck size={16} strokeWidth={2} aria-hidden="true" />}
            data-testid="purchase-submit"
          >
            {plan && Number.isFinite(total)
              ? `Activate plan · ${formatInr(total)}`
              : 'Activate plan'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {create.isError && !hasFieldErrors ? (
          <Notice tone="danger" role="alert">
            {errorMessage(create.error)}
          </Notice>
        ) : null}

        <Section
          step={1}
          title="Customer"
          hint="Who is buying. Search by name, company, phone or email."
        >
          <ExistingCustomerPicker
            selected={values.customer}
            onSelect={(customer) => update({ customer, gstin: customer?.gstNumber ?? '' })}
            error={errors.customerId ?? errors.customer}
            noMatch="No customer matches. New customers are added with New sale."
          />
        </Section>

        <Section step={2} title="Plan">
          <SelectField
            label="Subscription plan"
            name="planId"
            value={values.planId}
            onChange={(event) => {
              const chosen = software.find((p) => p.id === event.target.value);
              update({ planId: event.target.value, price: chosen ? String(chosen.price) : '' });
            }}
            error={errors.planId}
            hint={
              <>
                Only software plans are listed. Device plans need vehicles and a visit, so they are
                sold under{' '}
                <Link to="/sales/new" className="font-semibold text-brand-600 hover:underline">
                  New sale
                </Link>
                .
              </>
            }
            wrapperClassName="col-span-2"
            data-testid="purchase-plan"
          >
            <option value="">
              {plans.isPending
                ? 'Loading plans…'
                : software.length === 0
                  ? 'No software plans on sale'
                  : 'Choose a plan'}
            </option>
            {software.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {formatInr(p.price)}
              </option>
            ))}
          </SelectField>
          {plan ? <PlanSummary plan={plan} /> : null}
        </Section>

        <Section step={3} title="Price and GST" hint="All amounts in whole rupees (INR).">
          <TextField
            label="Price agreed"
            name="price"
            inputMode="numeric"
            value={values.price}
            onChange={(event) => update({ price: event.target.value })}
            error={errors.price}
            hint={
              plan && price !== plan.price && Number.isFinite(price)
                ? `List price is ${formatInr(plan.price)}.`
                : 'Before tax. Starts at the plan’s list price.'
            }
            leading={<span className="text-sm">₹</span>}
            codeLike
            data-testid="purchase-price"
          />
          <TextField
            label="GSTIN on the bill"
            name="gstin"
            optional
            value={values.gstin}
            onChange={(event) => update({ gstin: event.target.value.toUpperCase() })}
            error={errors.gstin}
            hint="Filled from the customer. Leave blank for a bill without GSTIN."
            placeholder="e.g. 33AAACM1234F1Z5"
            maxLength={15}
            codeLike
            data-testid="purchase-gstin"
          />
          <SwitchField
            label="Add GST at 18%"
            name="addGst"
            description="Splits into CGST 9% and SGST 9% of the price. You can change the amounts."
            checked={values.addGst}
            onChange={(event) => update({ addGst: event.target.checked })}
            className="col-span-2"
            data-testid="purchase-add-gst"
          />
          {values.addGst ? (
            <>
              <TextField
                label="CGST amount"
                name="cgst"
                inputMode="numeric"
                value={values.cgst}
                onChange={(event) => update({ cgst: event.target.value })}
                error={errors.cgst}
                leading={<span className="text-sm">₹</span>}
                codeLike
                data-testid="purchase-cgst"
              />
              <TextField
                label="SGST amount"
                name="sgst"
                inputMode="numeric"
                value={values.sgst}
                onChange={(event) => update({ sgst: event.target.value })}
                error={errors.sgst}
                leading={<span className="text-sm">₹</span>}
                codeLike
                data-testid="purchase-sgst"
              />
            </>
          ) : null}
          <dl className="col-span-2 space-y-1.5 rounded-card border border-line bg-surface px-4 py-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Price</dt>
              <dd className="code-like text-ink">
                {Number.isFinite(price) ? formatInr(price) : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">CGST + SGST</dt>
              <dd className="code-like text-ink">
                {Number.isFinite(cgst + sgst) ? formatInr(cgst + sgst) : '—'}
              </dd>
            </div>
            <div className="flex justify-between border-t border-line pt-1.5 font-bold">
              <dt className="text-ink">Total to collect</dt>
              <dd className="code-like text-ink" data-testid="purchase-total">
                {Number.isFinite(total) ? formatInr(total) : '—'}
              </dd>
            </div>
          </dl>
        </Section>

        <Section step={4} title="Start date and payment">
          <TextField
            label="Plan starts on"
            name="startsOn"
            type="date"
            value={values.startsOn}
            onChange={(event) => update({ startsOn: event.target.value })}
            error={errors.startsOn}
            hint={
              !plan
                ? 'The first day of cover.'
                : endsOn
                  ? `Covered until ${formatDate(endsOn)}.`
                  : 'Lifetime plan: never expires.'
            }
            data-testid="purchase-starts"
          />
          <SelectField
            label="Paid by"
            name="paymentMode"
            value={values.paymentMode}
            onChange={(event) => update({ paymentMode: event.target.value as PaymentMode })}
            data-testid="purchase-payment-mode"
          >
            {PaymentMode.options.map((mode) => (
              <option key={mode} value={mode}>
                {PAYMENT_MODE_LABEL[mode]}
              </option>
            ))}
          </SelectField>
          <div className="col-span-2">
            <RadioCards
              legend="Has the customer paid?"
              name="paymentStatus"
              value={values.paymentStatus}
              onChange={(paymentStatus) => update({ paymentStatus })}
              testId="purchase-payment-status"
              options={[
                { value: 'PAID', label: 'Paid', description: 'The money is received.' },
                {
                  value: 'PENDING',
                  label: 'Not yet',
                  description: 'The plan starts anyway; mark it paid later under Sales.',
                },
              ]}
            />
          </div>
          <TextField
            label="Payment reference"
            name="paymentReference"
            optional
            value={values.paymentReference}
            onChange={(event) => update({ paymentReference: event.target.value })}
            error={errors.paymentReference}
            placeholder="UPI id, cheque or bank reference"
            maxLength={80}
            wrapperClassName="col-span-2"
            data-testid="purchase-payment-reference"
          />
        </Section>

        {plan && plan.maxUsers !== null ? (
          <p className="flex items-center gap-2 pl-9 text-[13px] text-muted">
            <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            Once active, the customer can have {plural(plan.maxUsers, 'user')}. Add them under
            Subscription users.
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
