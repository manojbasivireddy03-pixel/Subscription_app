import {
  CreateSaleBody,
  type Customer,
  PaymentMode,
  PaymentStatus,
  PLAN_LABEL,
  resolveWorkflows,
  type SubscriptionPlan,
  workflowStepKeys,
} from '@fsm/contract';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, ButtonLink, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField, SwitchField, TextAreaField, TextField } from '@/components/ui/Field';
import { RadioCards } from '@/components/ui/RadioCards';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { usePlans } from '@/features/plans/queries';
import { CHECK_FIELDS, errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { formatInr, plural, todayDateOnly } from '@/lib/format';
import { PAYMENT_MODE_LABEL } from '@/lib/labels';
import { validityLine } from '@/features/plans/lib/planText';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { ExistingCustomerPicker } from '../components/CustomerPicker';
import { useCreateSale } from '../queries';

interface CustomerValues {
  name: string;
  companyName: string;
  phone: string;
  email: string;
  gstNumber: string;
  city: string;
  state: string;
  streetAddress: string;
  pincode: string;
}

interface VehicleValues {
  key: number;
  vehicleNumber: string;
  relayInstallation: boolean;
}

interface FormValues {
  customerMode: 'new' | 'existing';
  customer: CustomerValues;
  existing: Customer | null;
  planId: string;
  vehicles: VehicleValues[];
  appointmentFrom: string;
  appointmentTo: string;
  otherSite: boolean;
  site: { city: string; state: string; streetAddress: string };
  paymentMode: PaymentMode;
  paymentStatus: PaymentStatus;
  paymentReference: string;
  notes: string;
}

let vehicleKey = 0;
const newVehicle = (): VehicleValues => ({
  key: (vehicleKey += 1),
  vehicleNumber: '',
  relayInstallation: false,
});

const INITIAL: FormValues = {
  customerMode: 'new',
  customer: {
    name: '',
    companyName: '',
    phone: '',
    email: '',
    gstNumber: '',
    city: '',
    state: '',
    streetAddress: '',
    pincode: '',
  },
  existing: null,
  planId: '',
  vehicles: [newVehicle()],
  appointmentFrom: '',
  appointmentTo: '',
  otherSite: false,
  site: { city: '', state: '', streetAddress: '' },
  paymentMode: 'UPI',
  paymentStatus: 'PENDING',
  paymentReference: '',
  notes: '',
};

/** Human names of the fields, by dot path, for client-side error messages. */
const LABELS = {
  customer: 'Customer',
  customerId: 'Customer',
  'customer.name': 'Owner name',
  'customer.companyName': 'Company name',
  'customer.phone': 'Phone number',
  'customer.email': 'Email',
  'customer.gstNumber': 'GSTIN',
  'customer.city': 'City',
  'customer.state': 'State',
  'customer.streetAddress': 'Street address',
  'customer.pincode': 'PIN code',
  planId: 'Plan',
  vehicles: 'Vehicles',
  vehicleNumber: 'Vehicle number',
  appointmentFrom: 'Appointment start',
  appointmentTo: 'Appointment end',
  'site.city': 'Installation city',
  'site.state': 'Installation state',
  'site.streetAddress': 'Installation address',
  'payment.mode': 'Payment mode',
  'payment.status': 'Payment status',
  'payment.reference': 'Payment reference',
  notes: 'Notes',
} satisfies Record<string, string>;

/** `device` false: a software plan, sold without vehicles or a visit. */
function toBody(values: FormValues, device: boolean) {
  return {
    ...(values.customerMode === 'existing'
      ? { customerId: values.existing?.id ?? '' }
      : { customer: values.customer }),
    planId: values.planId,
    ...(device
      ? {
          vehicles: values.vehicles.map((v) => ({
            vehicleNumber: v.vehicleNumber,
            relayInstallation: v.relayInstallation,
          })),
          appointmentFrom: values.appointmentFrom,
          appointmentTo: values.appointmentTo,
          ...(values.otherSite ? { site: values.site } : {}),
        }
      : { vehicles: [] }),
    payment: {
      mode: values.paymentMode,
      status: values.paymentStatus,
      reference: values.paymentReference,
    },
    notes: values.notes,
  };
}

function planHasRelay(plan: SubscriptionPlan | undefined): boolean {
  const hardware = plan?.kind === 'DEVICE' ? plan.hardware : null;
  if (!hardware) return false;
  return resolveWorkflows('INSTALLATION', hardware).some((workflow) =>
    workflowStepKeys(workflow, hardware).includes('RELAY'),
  );
}

/**
 * What a device sale needs that the contract cannot check without knowing the plan type:
 * at least one vehicle and both visit dates. The server checks the same.
 */
function deviceSaleErrors(values: FormValues): FieldErrors {
  const errors: FieldErrors = {};
  if (values.vehicles.length === 0) errors.vehicles = 'Add at least one vehicle';
  if (!values.appointmentFrom) errors.appointmentFrom = 'Choose the first day technicians may come';
  if (!values.appointmentTo) errors.appointmentTo = 'Choose the last day technicians may come';
  return errors;
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <Card className="px-6 py-5">
      <div role="group" aria-labelledby={headingId}>
        <h2 id={headingId} className="text-base font-bold text-ink">
          {title}
        </h2>
        {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4">{children}</div>
      </div>
    </Card>
  );
}

/** Record a sale: the customer, the plan, the vehicles, the visit and the payment. */
export function NewSalePage() {
  useDocumentTitle('New sale');
  const navigate = useNavigate();
  const create = useCreateSale();
  const plans = usePlans({ activeOnly: true });
  const formRef = useRef<HTMLFormElement>(null);

  const [values, setValues] = useState<FormValues>(INITIAL);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});

  const plan = (plans.data ?? []).find((p) => p.id === values.planId);
  const isDevice = plan?.kind !== 'SOFTWARE';
  const body = useMemo(() => toBody(values, isDevice), [values, isDevice]);
  const clientErrors = useMemo(() => {
    const parsed = CreateSaleBody.safeParse(body);
    return {
      ...(isDevice ? deviceSaleErrors(values) : {}),
      ...(parsed.success ? {} : zodFieldErrors(parsed.error, body, LABELS)),
    };
  }, [body, isDevice, values]);

  const errorFor = (path: string): string | undefined =>
    serverErrors[path] ?? (submitted ? clientErrors[path] : undefined);

  const clearServer = (path: string) => {
    if (!serverErrors[path]) return;
    setServerErrors((previous) => {
      const { [path]: _cleared, ...rest } = previous;
      return rest;
    });
  };

  const patch = (next: Partial<FormValues>, path?: string) => {
    setValues((previous) => ({ ...previous, ...next }));
    if (path) clearServer(path);
  };
  const setCustomer = (key: keyof CustomerValues, value: string) => {
    setValues((previous) => ({ ...previous, customer: { ...previous.customer, [key]: value } }));
    clearServer(`customer.${key}`);
  };
  const setSite = (key: keyof FormValues['site'], value: string) => {
    setValues((previous) => ({ ...previous, site: { ...previous.site, [key]: value } }));
    clearServer(`site.${key}`);
  };
  const setVehicle = (index: number, next: Partial<VehicleValues>) => {
    setValues((previous) => ({
      ...previous,
      vehicles: previous.vehicles.map((v, i) => (i === index ? { ...v, ...next } : v)),
    }));
    clearServer(`vehicles.${index}.vehicleNumber`);
  };
  const addVehicle = () =>
    setValues((previous) => ({ ...previous, vehicles: [...previous.vehicles, newVehicle()] }));
  const removeVehicle = (index: number) => {
    setValues((previous) => ({
      ...previous,
      vehicles: previous.vehicles.filter((_, i) => i !== index),
    }));
    // Errors are keyed by position, which just shifted.
    setServerErrors((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([key]) => !key.startsWith('vehicles.'))),
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const parsed = CreateSaleBody.safeParse(body);
    if (!parsed.success || Object.keys(clientErrors).length > 0) {
      focusFirstError(formRef.current, clientErrors);
      return;
    }
    setServerErrors({});
    create.mutate(parsed.data, {
      onSuccess: (sale) => {
        toast.success(
          sale.planKind === 'DEVICE'
            ? `Sale ${sale.id} saved. ${plural(sale.subscriptions.length, 'installation ticket')} raised and offered to technicians.`
            : `Sale ${sale.id} saved. The ${sale.planName} subscription is active from today.`,
        );
        void navigate('/sales');
      },
      onError: (error) => {
        const fields: FieldErrors = {};
        for (const [path, message] of Object.entries(serverFieldErrors(error))) {
          fields[path.replace(/^body\./, '')] = message;
        }
        setServerErrors(fields);
        focusFirstError(formRef.current, fields);
      },
    });
  };

  const today = todayDateOnly();
  const relayApplies = planHasRelay(plan);
  const vehicleCount = values.vehicles.length;
  const perVehicle = plan ? plan.price + plan.installationCharge : 0;
  const total = isDevice ? perVehicle * vehicleCount : (plan?.price ?? 0);
  const devicePlans = (plans.data ?? []).filter((p) => p.kind === 'DEVICE');
  const softwarePlans = (plans.data ?? []).filter((p) => p.kind === 'SOFTWARE');

  const knownKeys = (key: string) =>
    key in LABELS || /^vehicles\.\d+\.vehicleNumber$/.test(key) || key === 'vehicles';
  const unplaced = Object.entries(serverErrors).filter(([key]) => !knownKeys(key));
  const placedCount = Object.keys(serverErrors).length - unplaced.length;
  const vehiclesError = errorFor('vehicles');

  return (
    <div className="flex h-full flex-col" data-testid="new-sale-page">
      <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-8 pt-7 pb-8">
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-muted hover:text-ink"
            >
              <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
              Sales
            </Link>
            <h1 className="mt-2 text-[26px] leading-tight font-bold tracking-tight text-ink">
              New sale
            </h1>
            <p className="mt-1 text-sm text-muted">
              Record who is buying, which plan and how they pay. A device plan raises one
              installation ticket per vehicle, and each vehicle's subscription starts when its
              installation is approved. A software plan starts the day it is sold.
            </p>

            <div className="mt-6 space-y-4">
              {create.isError ? (
                <Notice tone="danger" role="alert" data-testid="new-sale-error">
                  {placedCount > 0 ? CHECK_FIELDS : errorMessage(create.error)}
                  {placedCount > 0 && unplaced.length > 0 ? (
                    <ul className="mt-1 list-disc pl-5">
                      {unplaced.map(([key, message]) => (
                        <li key={key}>{message}</li>
                      ))}
                    </ul>
                  ) : null}
                </Notice>
              ) : null}

              <FormSection
                title="Customer"
                description="The fleet owner who is buying. The technician sees the name and phone after accepting the job."
              >
                <div className="col-span-2">
                  <RadioCards
                    legend="Customer"
                    name="customerMode"
                    value={values.customerMode}
                    onChange={(customerMode) => patch({ customerMode })}
                    testId="field-customerMode"
                    options={[
                      { value: 'new', label: 'New customer', description: 'First purchase' },
                      {
                        value: 'existing',
                        label: 'Existing customer',
                        description: 'Already bought from us',
                      },
                    ]}
                  />
                </div>
                {values.customerMode === 'existing' ? (
                  <ExistingCustomerPicker
                    selected={values.existing}
                    onSelect={(existing) => patch({ existing }, 'customerId')}
                    error={errorFor('customerId') ?? errorFor('customer')}
                  />
                ) : (
                  <>
                    <TextField
                      label={LABELS['customer.name']}
                      name="customer.name"
                      value={values.customer.name}
                      onChange={(event) => setCustomer('name', event.target.value)}
                      error={errorFor('customer.name')}
                      autoComplete="off"
                      data-testid="field-customer-name"
                    />
                    <TextField
                      label={LABELS['customer.companyName']}
                      name="customer.companyName"
                      optional
                      value={values.customer.companyName}
                      onChange={(event) => setCustomer('companyName', event.target.value)}
                      error={errorFor('customer.companyName')}
                      autoComplete="off"
                      data-testid="field-customer-company"
                    />
                    <TextField
                      label={LABELS['customer.phone']}
                      name="customer.phone"
                      type="tel"
                      inputMode="numeric"
                      value={values.customer.phone}
                      onChange={(event) => setCustomer('phone', event.target.value)}
                      error={errorFor('customer.phone')}
                      hint="10-digit mobile number. Identifies the customer."
                      autoComplete="off"
                      codeLike
                      data-testid="field-customer-phone"
                    />
                    <TextField
                      label={LABELS['customer.email']}
                      name="customer.email"
                      type="email"
                      inputMode="email"
                      optional
                      value={values.customer.email}
                      onChange={(event) => setCustomer('email', event.target.value)}
                      error={errorFor('customer.email')}
                      autoComplete="off"
                      data-testid="field-customer-email"
                    />
                    <TextField
                      label={LABELS['customer.gstNumber']}
                      name="customer.gstNumber"
                      optional
                      value={values.customer.gstNumber}
                      onChange={(event) =>
                        setCustomer('gstNumber', event.target.value.toUpperCase())
                      }
                      error={errorFor('customer.gstNumber')}
                      hint="For a GST invoice, e.g. 33AAACM1234F1Z5."
                      autoComplete="off"
                      spellCheck={false}
                      codeLike
                      data-testid="field-customer-gst"
                    />
                    <TextField
                      label={LABELS['customer.pincode']}
                      name="customer.pincode"
                      inputMode="numeric"
                      optional
                      value={values.customer.pincode}
                      onChange={(event) => setCustomer('pincode', event.target.value)}
                      error={errorFor('customer.pincode')}
                      maxLength={6}
                      codeLike
                      data-testid="field-customer-pincode"
                    />
                    <TextField
                      label={LABELS['customer.city']}
                      name="customer.city"
                      value={values.customer.city}
                      onChange={(event) => setCustomer('city', event.target.value)}
                      error={errorFor('customer.city')}
                      autoComplete="off"
                      data-testid="field-customer-city"
                    />
                    <TextField
                      label={LABELS['customer.state']}
                      name="customer.state"
                      value={values.customer.state}
                      onChange={(event) => setCustomer('state', event.target.value)}
                      error={errorFor('customer.state')}
                      autoComplete="off"
                      data-testid="field-customer-state"
                    />
                    <TextAreaField
                      label={LABELS['customer.streetAddress']}
                      name="customer.streetAddress"
                      optional
                      value={values.customer.streetAddress}
                      onChange={(event) => setCustomer('streetAddress', event.target.value)}
                      error={errorFor('customer.streetAddress')}
                      maxLength={240}
                      rows={2}
                      className="min-h-[64px]"
                      wrapperClassName="col-span-2"
                      data-testid="field-customer-street"
                    />
                  </>
                )}
              </FormSection>

              <FormSection title="Plan">
                <SelectField
                  label={LABELS.planId}
                  name="planId"
                  value={values.planId}
                  onChange={(event) => patch({ planId: event.target.value }, 'planId')}
                  error={errorFor('planId')}
                  hint={
                    plan
                      ? plan.kind === 'DEVICE'
                        ? `${plan.hardware ? PLAN_LABEL[plan.hardware] : 'Device'}, ${validityLine(plan).toLowerCase()}. ${formatInr(plan.price)} + ${formatInr(plan.installationCharge)} installation per vehicle. Starts when the installation is approved.`
                        : `Software, ${validityLine(plan).toLowerCase()}. ${formatInr(plan.price)}. Starts today; no vehicles or visit needed.`
                      : plans.data && plans.data.length === 0
                        ? 'No plan is on sale. An admin creates plans under Subscription plans.'
                        : 'Decides what the customer gets, for how long and the price.'
                  }
                  wrapperClassName="col-span-2"
                  data-testid="field-planId"
                >
                  <option value="">Choose a plan</option>
                  {[
                    { label: 'Device plans (per vehicle)', items: devicePlans },
                    { label: 'Software plans', items: softwarePlans },
                  ].map((group) =>
                    group.items.length > 0 ? (
                      <optgroup key={group.label} label={group.label}>
                        {group.items.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name} · {formatInr(option.price)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null,
                  )}
                </SelectField>
              </FormSection>

              {isDevice ? (
                <>
                  <FormSection
                    title={`Vehicles (${vehicleCount})`}
                    description="One installation ticket and one subscription per vehicle."
                  >
                    <div className="col-span-2 space-y-3">
                      {values.vehicles.map((vehicle, index) => (
                        <div
                          key={vehicle.key}
                          className="flex flex-wrap items-start gap-3"
                          data-testid={`vehicle-${index}`}
                        >
                          <TextField
                            label={`Vehicle ${index + 1}`}
                            name={`vehicles.${index}.vehicleNumber`}
                            value={vehicle.vehicleNumber}
                            onChange={(event) =>
                              setVehicle(index, { vehicleNumber: event.target.value.toUpperCase() })
                            }
                            error={errorFor(`vehicles.${index}.vehicleNumber`)}
                            placeholder="TN09BX4521"
                            autoCapitalize="characters"
                            autoComplete="off"
                            spellCheck={false}
                            codeLike
                            wrapperClassName="w-56"
                            data-testid={`field-vehicle-${index}`}
                          />
                          <SwitchField
                            label="Relay"
                            name={`vehicles.${index}.relayInstallation`}
                            description={
                              relayApplies ? 'Fit an engine-cut relay' : 'Not on this plan'
                            }
                            checked={relayApplies && vehicle.relayInstallation}
                            disabled={!relayApplies}
                            onChange={(event) =>
                              setVehicle(index, { relayInstallation: event.target.checked })
                            }
                            className="mt-6 flex-1"
                          />
                          {vehicleCount > 1 ? (
                            <IconButton
                              label={`Remove vehicle ${index + 1}`}
                              onClick={() => removeVehicle(index)}
                              className="mt-6"
                            >
                              <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
                            </IconButton>
                          ) : null}
                        </div>
                      ))}
                      {vehiclesError ? (
                        <p className="text-[13px] text-danger">{vehiclesError}</p>
                      ) : null}
                      <Button
                        size="sm"
                        onClick={addVehicle}
                        disabled={vehicleCount >= 50}
                        icon={<Plus size={14} strokeWidth={2} aria-hidden="true" />}
                        data-testid="add-vehicle"
                      >
                        Add vehicle
                      </Button>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Installation visit"
                    description="When and where the technicians fit the hardware."
                  >
                    <TextField
                      label={LABELS.appointmentFrom}
                      name="appointmentFrom"
                      type="date"
                      min={today}
                      value={values.appointmentFrom}
                      onChange={(event) => {
                        const from = event.target.value;
                        patch(
                          {
                            appointmentFrom: from,
                            ...(!values.appointmentTo || values.appointmentTo < from
                              ? { appointmentTo: from }
                              : {}),
                          },
                          'appointmentFrom',
                        );
                      }}
                      error={errorFor('appointmentFrom')}
                      data-testid="field-appointmentFrom"
                    />
                    <TextField
                      label={LABELS.appointmentTo}
                      name="appointmentTo"
                      type="date"
                      min={values.appointmentFrom || today}
                      value={values.appointmentTo}
                      onChange={(event) =>
                        patch({ appointmentTo: event.target.value }, 'appointmentTo')
                      }
                      error={errorFor('appointmentTo')}
                      data-testid="field-appointmentTo"
                    />
                    <SwitchField
                      label="Install at another address"
                      name="otherSite"
                      description={
                        values.otherSite
                          ? 'The vehicles are at the address below.'
                          : "The vehicles are fitted at the customer's address."
                      }
                      checked={values.otherSite}
                      onChange={(event) => patch({ otherSite: event.target.checked })}
                      className="col-span-2"
                      data-testid="field-otherSite"
                    />
                    {values.otherSite ? (
                      <>
                        <TextField
                          label={LABELS['site.city']}
                          name="site.city"
                          value={values.site.city}
                          onChange={(event) => setSite('city', event.target.value)}
                          error={errorFor('site.city')}
                          hint="The job is offered to technicians based in this city."
                          autoComplete="off"
                          data-testid="field-site-city"
                        />
                        <TextField
                          label={LABELS['site.state']}
                          name="site.state"
                          value={values.site.state}
                          onChange={(event) => setSite('state', event.target.value)}
                          error={errorFor('site.state')}
                          autoComplete="off"
                          data-testid="field-site-state"
                        />
                        <TextAreaField
                          label={LABELS['site.streetAddress']}
                          name="site.streetAddress"
                          optional
                          value={values.site.streetAddress}
                          onChange={(event) => setSite('streetAddress', event.target.value)}
                          error={errorFor('site.streetAddress')}
                          hint="Yard, depot or landmark."
                          maxLength={240}
                          rows={2}
                          className="min-h-[64px]"
                          wrapperClassName="col-span-2"
                          data-testid="field-site-street"
                        />
                      </>
                    ) : null}
                  </FormSection>
                </>
              ) : null}

              <FormSection title="Payment">
                <SelectField
                  label={LABELS['payment.mode']}
                  name="payment.mode"
                  value={values.paymentMode}
                  onChange={(event) => {
                    const mode = PaymentMode.safeParse(event.target.value).data;
                    if (mode) patch({ paymentMode: mode }, 'payment.mode');
                  }}
                  error={errorFor('payment.mode')}
                  data-testid="field-payment-mode"
                >
                  {PaymentMode.options.map((mode) => (
                    <option key={mode} value={mode}>
                      {PAYMENT_MODE_LABEL[mode]}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label={LABELS['payment.status']}
                  name="payment.status"
                  value={values.paymentStatus}
                  onChange={(event) => {
                    const status = PaymentStatus.safeParse(event.target.value).data;
                    if (status) patch({ paymentStatus: status }, 'payment.status');
                  }}
                  error={errorFor('payment.status')}
                  hint="You can mark it paid later from the sale."
                  data-testid="field-payment-status"
                >
                  <option value="PENDING">Not paid yet</option>
                  <option value="PAID">Paid</option>
                </SelectField>
                <TextField
                  label={LABELS['payment.reference']}
                  name="payment.reference"
                  optional
                  value={values.paymentReference}
                  onChange={(event) =>
                    patch({ paymentReference: event.target.value }, 'payment.reference')
                  }
                  error={errorFor('payment.reference')}
                  placeholder="UPI / UTR / cheque number"
                  maxLength={80}
                  autoComplete="off"
                  wrapperClassName="col-span-2"
                  data-testid="field-payment-reference"
                />
                <TextAreaField
                  label={LABELS.notes}
                  name="notes"
                  optional
                  value={values.notes}
                  onChange={(event) => patch({ notes: event.target.value }, 'notes')}
                  error={errorFor('notes')}
                  maxLength={500}
                  rows={2}
                  className="min-h-[64px]"
                  wrapperClassName="col-span-2"
                  data-testid="field-notes"
                />
                <div
                  className="col-span-2 flex items-center justify-between rounded-card bg-surface px-4 py-3"
                  data-testid="sale-total"
                >
                  <span className="text-sm text-ink-soft">
                    {!plan
                      ? 'Choose a plan to see the total'
                      : isDevice
                        ? `${plural(vehicleCount, 'vehicle')} × ${formatInr(perVehicle)}`
                        : plan.name}
                  </span>
                  <span className="code-like text-lg font-bold text-ink">{formatInr(total)}</span>
                </div>
              </FormSection>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t border-line bg-card">
          <div className="mx-auto flex max-w-3xl items-center justify-end gap-2 px-8 py-3.5">
            <ButtonLink to="/sales">Discard</ButtonLink>
            <Button
              type="submit"
              variant="primary"
              loading={create.isPending}
              data-testid="new-sale-submit"
            >
              {isDevice ? `Save sale and raise ${plural(vehicleCount, 'ticket')}` : 'Save sale'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
