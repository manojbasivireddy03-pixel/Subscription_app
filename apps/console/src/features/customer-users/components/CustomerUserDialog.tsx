import {
  CreateCustomerUserBody,
  CUSTOMER_USER_ROLE_HINT,
  CUSTOMER_USER_ROLE_LABEL,
  type CustomerUser,
  CustomerUserRole,
  formatDate,
} from '@fsm/contract';
import { type FormEvent, type ReactNode, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, SwitchField, TextField } from '@/components/ui/Field';
import { RadioCards } from '@/components/ui/RadioCards';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { plural } from '@/lib/format';
import {
  useCreateCustomerUser,
  useCustomerOptions,
  useSeats,
  useUpdateCustomerUser,
} from '../queries';
import { SeatMeter } from './SeatMeter';

const LABELS = {
  customerId: 'Customer',
  fullName: 'Full name',
  email: 'Email address',
  phone: 'Mobile number',
  role: 'Role',
};

interface Values {
  customerId: string;
  fullName: string;
  email: string;
  phone: string;
  role: CustomerUserRole;
  active: boolean;
}

function Section({ step, title, children }: { step: number; title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div className="mb-3 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-600"
        >
          {step}
        </span>
        <h3 className="text-sm font-bold text-ink">{title}</h3>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 pl-9">{children}</div>
    </section>
  );
}

/** How many users the chosen customer may have, and from which plans. */
function SeatPanel({ customerId, editing }: { customerId: string; editing: CustomerUser | null }) {
  const seats = useSeats(customerId || null);
  if (!customerId) {
    return (
      <p className="col-span-2 text-[13px] text-muted">
        Choose a customer to see how many users their plan allows.
      </p>
    );
  }
  if (seats.isPending)
    return <p className="col-span-2 text-[13px] text-muted">Checking their plan…</p>;
  if (seats.isError) {
    return (
      <Notice tone="danger" className="col-span-2">
        {errorMessage(seats.error)}
      </Notice>
    );
  }
  const { allowed, used, plans } = seats.data;
  // The user being edited already holds one of the seats in use.
  const free = allowed - used + (editing?.active ? 1 : 0);
  return (
    <div className="col-span-2 rounded-card border border-line bg-surface px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {plans.length === 0 ? (
            <p className="text-sm font-semibold text-danger">No active software plan</p>
          ) : (
            <ul className="space-y-0.5">
              {plans.map((plan, index) => (
                <li key={index} className="text-sm text-ink">
                  <span className="font-semibold">{plan.name}</span>
                  <span className="text-muted">
                    {' '}
                    · {plural(plan.maxUsers, 'user')} ·{' '}
                    {plan.endsOn ? `until ${formatDate(plan.endsOn)}` : 'lifetime'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[13px] text-muted">
            {plans.length === 0
              ? 'Users can only be added once the customer has a software plan. Sell one under Sales.'
              : free > 0
                ? `${plural(free, 'seat')} free.`
                : 'All seats are in use. Deactivate another user, or add this one as inactive.'}
          </p>
        </div>
        <SeatMeter used={used} allowed={allowed} className="w-32 shrink-0" />
      </div>
    </div>
  );
}

/** Add a user to a customer, or change one. */
export function CustomerUserDialog({
  user,
  onClose,
}: {
  user: CustomerUser | null;
  onClose: () => void;
}) {
  const create = useCreateCustomerUser();
  const update = useUpdateCustomerUser();
  const mutation = user ? update : create;
  const customers = useCustomerOptions();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [values, setValues] = useState<Values>(() =>
    user
      ? {
          customerId: user.customerId,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone ?? '',
          role: user.role,
          active: user.active,
        }
      : { customerId: '', fullName: '', email: '', phone: '', role: 'EXECUTIVE', active: true },
  );
  const [errors, setErrors] = useState<FieldErrors>({});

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
    const parsed = CreateCustomerUserBody.safeParse(values);
    if (!parsed.success) {
      const next = zodFieldErrors(parsed.error, values, LABELS);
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
    const onSuccess = (saved: CustomerUser) => {
      toast.success(
        user
          ? `${saved.fullName} saved.`
          : `${saved.fullName} added to ${saved.customerName}.${saved.active ? ' They can sign in now.' : ''}`,
      );
      onClose();
    };
    if (user) {
      const { customerId: _fixed, ...changes } = parsed.data;
      update.mutate(
        { id: user.id, body: { ...changes, phone: changes.phone ?? '' } },
        { onSuccess, onError },
      );
    } else {
      create.mutate(parsed.data, { onSuccess, onError });
    }
  };

  const hasFieldErrors = Object.keys(errors).length > 0;

  return (
    <Dialog
      title={user ? `Edit ${user.fullName}` : 'Add subscription user'}
      description={
        user
          ? `A user of ${user.customerName}.`
          : "Give someone at a customer access to the customer's software. Each customer can have as many active users as its plan allows."
      }
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      testId="customer-user-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={mutation.isPending}
            data-testid="customer-user-submit"
          >
            {user ? 'Save changes' : 'Add user'}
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

        <Section step={1} title="Customer">
          <SelectField
            label={LABELS.customerId}
            name="customerId"
            value={values.customerId}
            onChange={(event) => set('customerId', event.target.value)}
            error={errors.customerId}
            disabled={Boolean(user)}
            hint={
              user
                ? 'A user stays with their customer. To move them, add them again under the other customer.'
                : 'The company this person works for.'
            }
            wrapperClassName="col-span-2"
            data-testid="customer-user-customer"
          >
            <option value="">
              {customers.isPending ? 'Loading customers…' : 'Choose a customer'}
            </option>
            {(customers.data ?? []).map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.companyName
                  ? `${customer.name} (${customer.companyName})`
                  : customer.name}
              </option>
            ))}
          </SelectField>
          <SeatPanel customerId={values.customerId} editing={user} />
        </Section>

        <Section step={2} title="About the person">
          <TextField
            label={LABELS.fullName}
            name="fullName"
            value={values.fullName}
            onChange={(event) => set('fullName', event.target.value)}
            error={errors.fullName}
            placeholder="e.g. Priya Raman"
            autoComplete="off"
            data-autofocus
            data-testid="customer-user-name"
          />
          <TextField
            label={LABELS.phone}
            name="phone"
            type="tel"
            inputMode="numeric"
            optional
            value={values.phone}
            onChange={(event) => set('phone', event.target.value)}
            error={errors.phone}
            hint="For reaching them about their account."
            autoComplete="off"
            codeLike
            data-testid="customer-user-phone"
          />
          <TextField
            label={LABELS.email}
            name="email"
            type="email"
            inputMode="email"
            value={values.email}
            onChange={(event) => set('email', event.target.value)}
            error={errors.email}
            placeholder="name@company.com"
            hint="They sign in with this address. Each email can belong to only one user."
            autoComplete="off"
            wrapperClassName="col-span-2"
            data-testid="customer-user-email"
          />
        </Section>

        <Section step={3} title="Role">
          <div className="col-span-2">
            <RadioCards
              legend="What can they do?"
              name="role"
              value={values.role}
              onChange={(role) => set('role', role)}
              testId="customer-user-role"
              options={CustomerUserRole.options.map((role) => ({
                value: role,
                label: CUSTOMER_USER_ROLE_LABEL[role],
                description: CUSTOMER_USER_ROLE_HINT[role],
              }))}
            />
          </div>
        </Section>

        <Section step={4} title="Access">
          <SwitchField
            label="Can sign in"
            name="active"
            description="Turn off to block their access without deleting them. Inactive users do not use a seat."
            checked={values.active}
            onChange={(event) => set('active', event.target.checked)}
            className="col-span-2"
            data-testid="customer-user-active"
          />
        </Section>
      </div>
    </Dialog>
  );
}
