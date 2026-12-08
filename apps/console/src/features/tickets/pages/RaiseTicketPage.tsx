import {
  CreateTicketBody,
  Plan,
  PLAN_LABEL,
  resolveWorkflows,
  type TicketType,
  WORKFLOW_LABEL,
  workflowStepKeys,
} from '@fsm/contract';
import { ArrowLeft } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField, SwitchField, TextAreaField, TextField } from '@/components/ui/Field';
import { RadioCards } from '@/components/ui/RadioCards';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { useTechnicians } from '@/features/technicians/queries';
import { CHECK_FIELDS, errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { plural, todayDateOnly } from '@/lib/format';
import { usePageHeading } from '@/lib/pageHeading';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { TechnicianPicker } from '../components/TechnicianPicker';
import type { TicketDrawerState } from '../components/TicketDrawer';
import { initialBroadcast } from '../lib/ticketText';
import { useCreateTicket } from '../queries';

interface FormValues {
  type: TicketType;
  plan: Plan | '';
  vehicleNumber: string;
  foName: string;
  foPhone: string;
  appointmentFrom: string;
  appointmentTo: string;
  dueDate: string;
  city: string;
  state: string;
  streetAddress: string;
  relayInstallation: boolean;
  serviceChargeApplicable: boolean;
  issueDescription: string;
  existingDeviceIdentifier: string;
}
type FieldName = keyof FormValues;

/** What happens once the ticket is raised. */
type DispatchChoice = 'TECHNICIAN' | 'BROADCAST' | 'LATER';
const DISPATCH_OPTIONS: ReadonlyArray<{
  value: DispatchChoice;
  label: string;
  description: string;
}> = [
  {
    value: 'TECHNICIAN',
    label: 'Assign a technician',
    description: 'They get the job on their phone and accept or reject it.',
  },
  {
    value: 'BROADCAST',
    label: 'Offer to the city',
    description: 'Every online technician in the city; the first to accept gets it.',
  },
  {
    value: 'LATER',
    label: 'Assign later',
    description: 'Keep it under "Needs a technician" until you choose.',
  },
];

const INITIAL: FormValues = {
  type: 'INSTALLATION',
  plan: '',
  vehicleNumber: '',
  foName: '',
  foPhone: '',
  appointmentFrom: '',
  appointmentTo: '',
  dueDate: '',
  city: '',
  state: '',
  streetAddress: '',
  relayInstallation: false,
  serviceChargeApplicable: false,
  issueDescription: '',
  existingDeviceIdentifier: '',
};

const LABELS: Record<FieldName, string> = {
  type: 'Job type',
  plan: 'Device type',
  vehicleNumber: 'Vehicle registration number',
  foName: 'Fleet owner name',
  foPhone: 'Fleet owner phone number',
  appointmentFrom: 'Appointment start date',
  appointmentTo: 'Appointment end date',
  dueDate: 'Job completion due date',
  city: 'City',
  state: 'State',
  streetAddress: 'Street address',
  relayInstallation: 'Relay installation',
  serviceChargeApplicable: 'Service charge applicable',
  issueDescription: 'Issue description',
  existingDeviceIdentifier: 'Device identifier already on the vehicle',
};

/** The request body exactly as the contract wants it; optional blanks are left out. */
function toBody(values: FormValues) {
  const service = values.type === 'SERVICE';
  return {
    type: values.type,
    plan: values.plan,
    vehicleNumber: values.vehicleNumber,
    foName: values.foName,
    foPhone: values.foPhone,
    appointmentFrom: values.appointmentFrom,
    appointmentTo: values.appointmentTo,
    ...(values.dueDate ? { dueDate: values.dueDate } : {}),
    city: values.city,
    state: values.state,
    streetAddress: values.streetAddress,
    relayInstallation: values.relayInstallation,
    serviceChargeApplicable: values.serviceChargeApplicable,
    ...(service && values.issueDescription.trim()
      ? { issueDescription: values.issueDescription }
      : {}),
    ...(service && values.existingDeviceIdentifier.trim()
      ? { existingDeviceIdentifier: values.existingDeviceIdentifier }
      : {}),
  };
}

/** Whether any workflow of this job has a relay step; if not, the relay option means nothing. */
function hasRelayStep(type: TicketType, plan: Plan | ''): boolean {
  if (!plan) return true;
  return resolveWorkflows(type, plan).some((workflow) =>
    workflowStepKeys(workflow, plan).includes('RELAY'),
  );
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

export function RaiseTicketPage() {
  usePageHeading(
    'Raise ticket',
    'Fill in the job, then choose who does it: a technician you pick (they accept or reject it), everyone online in the city, or nobody yet.',
  );
  useDocumentTitle('Raise ticket');
  const navigate = useNavigate();
  const create = useCreateTicket();
  const technicians = useTechnicians();
  const formRef = useRef<HTMLFormElement>(null);
  const cityListId = useId();

  const [values, setValues] = useState<FormValues>(INITIAL);
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  /** Due date follows the appointment end until someone types a different one. */
  const [dueDateEdited, setDueDateEdited] = useState(false);
  const [dispatchChoice, setDispatchChoice] = useState<DispatchChoice>('TECHNICIAN');
  const [technicianId, setTechnicianId] = useState('');
  const technicianError =
    submitted && dispatchChoice === 'TECHNICIAN' && !technicianId
      ? 'Choose the technician for this job'
      : undefined;

  const body = useMemo(() => toBody(values), [values]);
  const clientErrors = useMemo(() => {
    const parsed = CreateTicketBody.safeParse(body);
    return parsed.success ? {} : zodFieldErrors(parsed.error, body, LABELS);
  }, [body]);

  const errorFor = (name: FieldName): string | undefined =>
    serverErrors[name] ?? (submitted || touched[name] ? clientErrors[name] : undefined);

  const set = <K extends FieldName>(name: K, value: FormValues[K]) => {
    setValues((previous) => {
      const next = { ...previous, [name]: value };
      if (name === 'appointmentFrom' && typeof value === 'string') {
        if (!next.appointmentTo || next.appointmentTo < value) next.appointmentTo = value;
      }
      if ((name === 'appointmentFrom' || name === 'appointmentTo') && !dueDateEdited) {
        next.dueDate = next.appointmentTo;
      }
      if (!hasRelayStep(next.type, next.plan)) next.relayInstallation = false;
      return next;
    });
    if (serverErrors[name]) {
      setServerErrors((previous) => {
        const { [name]: _cleared, ...rest } = previous;
        return rest;
      });
    }
  };
  const blur = (name: FieldName) => () => setTouched((previous) => ({ ...previous, [name]: true }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const parsed = CreateTicketBody.safeParse(body);
    if (!parsed.success) {
      focusFirstError(formRef.current, zodFieldErrors(parsed.error, body, LABELS));
      return;
    }
    if (dispatchChoice === 'TECHNICIAN' && !technicianId) {
      formRef.current
        ?.querySelector('[data-testid="technician-picker"]')
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    setServerErrors({});
    const dispatch =
      dispatchChoice === 'TECHNICIAN'
        ? { mode: 'TECHNICIAN' as const, technicianId }
        : { mode: dispatchChoice };
    create.mutate(
      { ...parsed.data, dispatch },
      {
        onSuccess: (ticket) => {
          const broadcast = initialBroadcast(ticket);
          const chosen = technicians.data?.find((t) => t.id === technicianId)?.name;
          toast.success(
            ticket.status === 'PENDING_DISPATCH'
              ? `Ticket ${ticket.id} raised. Assign a technician when you are ready.`
              : ticket.dispatchMode === 'DIRECT'
                ? `Ticket ${ticket.id} raised and offered to ${chosen ?? 'the technician'}.`
                : `Ticket ${ticket.id} raised.${broadcast ? ` ${broadcast.message}.` : ''}`,
          );
          const state: TicketDrawerState = { justRaised: true };
          void navigate(`/tickets/${ticket.id}`, { state });
        },
        onError: (error) => {
          const fields: FieldErrors = {};
          for (const [path, message] of Object.entries(serverFieldErrors(error))) {
            fields[path.replace(/^body\./, '')] = message;
          }
          setServerErrors(fields);
          focusFirstError(formRef.current, fields);
        },
      },
    );
  };

  const today = todayDateOnly();
  const relayApplies = hasRelayStep(values.type, values.plan);
  const workflows = values.plan ? resolveWorkflows(values.type, values.plan) : [];

  const roster = technicians.data ?? [];
  const cities = [...new Set(roster.flatMap((t) => (t.city ? [t.city] : [])))].sort();
  const cityKey = values.city.trim().toLowerCase();
  const inCity = roster.filter((t) => (t.city ?? '').trim().toLowerCase() === cityKey);
  const cityHint: ReactNode =
    !cityKey || !technicians.data
      ? 'Technicians based in this city are suggested first.'
      : inCity.length === 0
        ? `No technician is based in ${values.city.trim()}. Choose someone willing to travel, or assign later.`
        : `${plural(inCity.length, 'technician')} based here, ${inCity.filter((t) => t.isOnline).length} online now.`;

  const unplacedServerErrors = Object.entries(serverErrors).filter(([key]) => !(key in LABELS));
  const placedServerErrors = Object.keys(serverErrors).length - unplacedServerErrors.length;

  return (
    <div className="flex h-full flex-col" data-testid="raise-ticket-page">
      <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-8 pt-7 pb-8">
            <Link
              to="/tickets"
              className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-muted hover:text-ink"
            >
              <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
              Tickets
            </Link>

            <div className="mt-6 space-y-4">
              {create.isError ? (
                <Notice tone="danger" role="alert" data-testid="raise-ticket-error">
                  {placedServerErrors > 0 ? CHECK_FIELDS : errorMessage(create.error)}
                  {placedServerErrors > 0 && unplacedServerErrors.length > 0 ? (
                    <ul className="mt-1 list-disc pl-5">
                      {unplacedServerErrors.map(([key, message]) => (
                        <li key={key}>{message}</li>
                      ))}
                    </ul>
                  ) : null}
                </Notice>
              ) : null}

              <FormSection title="Job">
                <div className="col-span-2">
                  <RadioCards
                    legend={LABELS.type}
                    name="type"
                    value={values.type}
                    onChange={(type) => set('type', type)}
                    testId="field-type"
                    options={[
                      {
                        value: 'INSTALLATION',
                        label: 'Installation',
                        description: 'Fit new hardware on a vehicle',
                      },
                      {
                        value: 'SERVICE',
                        label: 'Service',
                        description: 'Repair hardware that is already fitted',
                      },
                    ]}
                  />
                </div>
                <SelectField
                  label={LABELS.plan}
                  name="plan"
                  value={values.plan}
                  onChange={(event) => set('plan', Plan.safeParse(event.target.value).data ?? '')}
                  onBlur={blur('plan')}
                  error={errorFor('plan')}
                  hint={
                    workflows.length > 0
                      ? `The technician will run: ${workflows.map((w) => WORKFLOW_LABEL[w]).join(', then ')}.`
                      : 'What the fleet owner bought. It decides the hardware and the steps.'
                  }
                  wrapperClassName="col-span-2"
                  data-testid="field-plan"
                >
                  <option value="">Choose a plan</option>
                  {Plan.options.map((plan) => (
                    <option key={plan} value={plan}>
                      {PLAN_LABEL[plan]}
                    </option>
                  ))}
                </SelectField>
              </FormSection>

              <FormSection title="Vehicle and fleet owner">
                <TextField
                  label={LABELS.vehicleNumber}
                  name="vehicleNumber"
                  value={values.vehicleNumber}
                  onChange={(event) => set('vehicleNumber', event.target.value.toUpperCase())}
                  onBlur={blur('vehicleNumber')}
                  error={errorFor('vehicleNumber')}
                  placeholder="TN09BX4521"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  codeLike
                  wrapperClassName="col-span-2 sm:col-span-1"
                  data-testid="field-vehicleNumber"
                />
                <div className="hidden sm:block" />
                <TextField
                  label={LABELS.foName}
                  name="foName"
                  value={values.foName}
                  onChange={(event) => set('foName', event.target.value)}
                  onBlur={blur('foName')}
                  error={errorFor('foName')}
                  autoComplete="off"
                  data-testid="field-foName"
                />
                <TextField
                  label={LABELS.foPhone}
                  name="foPhone"
                  type="tel"
                  inputMode="numeric"
                  value={values.foPhone}
                  onChange={(event) => set('foPhone', event.target.value)}
                  onBlur={blur('foPhone')}
                  error={errorFor('foPhone')}
                  hint="10-digit mobile number. Shown to the technician only after they accept."
                  autoComplete="off"
                  codeLike
                  data-testid="field-foPhone"
                />
              </FormSection>

              <FormSection title="Appointment">
                <TextField
                  label={LABELS.appointmentFrom}
                  name="appointmentFrom"
                  type="date"
                  min={today}
                  value={values.appointmentFrom}
                  onChange={(event) => set('appointmentFrom', event.target.value)}
                  onBlur={blur('appointmentFrom')}
                  error={errorFor('appointmentFrom')}
                  data-testid="field-appointmentFrom"
                />
                <TextField
                  label={LABELS.appointmentTo}
                  name="appointmentTo"
                  type="date"
                  min={values.appointmentFrom || today}
                  value={values.appointmentTo}
                  onChange={(event) => set('appointmentTo', event.target.value)}
                  onBlur={blur('appointmentTo')}
                  error={errorFor('appointmentTo')}
                  data-testid="field-appointmentTo"
                />
                <TextField
                  label={LABELS.dueDate}
                  name="dueDate"
                  type="date"
                  min={today}
                  value={values.dueDate}
                  onChange={(event) => {
                    setDueDateEdited(event.target.value !== '');
                    set('dueDate', event.target.value || values.appointmentTo);
                  }}
                  onBlur={blur('dueDate')}
                  error={errorFor('dueDate')}
                  hint={
                    dueDateEdited
                      ? 'The job should be finished by this date.'
                      : 'Follows the appointment end unless you change it.'
                  }
                  data-testid="field-dueDate"
                />
              </FormSection>

              <FormSection title="Where the vehicle is">
                <TextField
                  label={LABELS.city}
                  name="city"
                  value={values.city}
                  onChange={(event) => set('city', event.target.value)}
                  onBlur={blur('city')}
                  error={errorFor('city')}
                  hint={cityHint}
                  list={cityListId}
                  autoComplete="off"
                  data-testid="field-city"
                />
                <datalist id={cityListId}>
                  {cities.map((city) => (
                    <option key={city} value={city} />
                  ))}
                </datalist>
                <TextField
                  label={LABELS.state}
                  name="state"
                  value={values.state}
                  onChange={(event) => set('state', event.target.value)}
                  onBlur={blur('state')}
                  error={errorFor('state')}
                  autoComplete="off"
                  data-testid="field-state"
                />
                <TextAreaField
                  label={LABELS.streetAddress}
                  name="streetAddress"
                  optional
                  value={values.streetAddress}
                  onChange={(event) => set('streetAddress', event.target.value)}
                  onBlur={blur('streetAddress')}
                  error={errorFor('streetAddress')}
                  hint="Yard, depot or landmark. Shown to the technician only after they accept."
                  maxLength={240}
                  rows={2}
                  className="min-h-[64px]"
                  wrapperClassName="col-span-2"
                  data-testid="field-streetAddress"
                />
              </FormSection>

              <FormSection title="Options">
                <SwitchField
                  label={LABELS.relayInstallation}
                  name="relayInstallation"
                  description={
                    relayApplies
                      ? 'Adds the relay check: the technician proves the engine can be cut remotely.'
                      : 'Not available: this plan has no relay step.'
                  }
                  checked={values.relayInstallation}
                  disabled={!relayApplies}
                  onChange={(event) => set('relayInstallation', event.target.checked)}
                  className="col-span-2"
                  data-testid="field-relayInstallation"
                />
                <SwitchField
                  label={LABELS.serviceChargeApplicable}
                  name="serviceChargeApplicable"
                  description="The technician is told a charge applies to this visit."
                  checked={values.serviceChargeApplicable}
                  onChange={(event) => set('serviceChargeApplicable', event.target.checked)}
                  className="col-span-2"
                  data-testid="field-serviceChargeApplicable"
                />
              </FormSection>

              {values.type === 'SERVICE' ? (
                <FormSection
                  title="Service details"
                  description="What the technician needs to know before they reach the vehicle."
                >
                  <TextAreaField
                    label={LABELS.issueDescription}
                    name="issueDescription"
                    optional
                    value={values.issueDescription}
                    onChange={(event) => set('issueDescription', event.target.value)}
                    onBlur={blur('issueDescription')}
                    error={errorFor('issueDescription')}
                    placeholder="What the fleet owner reported, in their words"
                    maxLength={500}
                    wrapperClassName="col-span-2"
                    data-testid="field-issueDescription"
                  />
                  <TextField
                    label={LABELS.existingDeviceIdentifier}
                    name="existingDeviceIdentifier"
                    optional
                    value={values.existingDeviceIdentifier}
                    onChange={(event) =>
                      set('existingDeviceIdentifier', event.target.value.toUpperCase())
                    }
                    onBlur={blur('existingDeviceIdentifier')}
                    error={errorFor('existingDeviceIdentifier')}
                    hint="IMEI of the tracker already on the vehicle. Lets the technician read it before starting."
                    autoComplete="off"
                    spellCheck={false}
                    codeLike
                    wrapperClassName="col-span-2"
                    data-testid="field-existingDeviceIdentifier"
                  />
                </FormSection>
              ) : null}

              <FormSection
                title="Who does the job"
                description="You are told when the technician accepts or rejects, with their reason."
              >
                <div className="col-span-2">
                  <RadioCards
                    legend="After raising the ticket"
                    name="dispatch"
                    value={dispatchChoice}
                    options={DISPATCH_OPTIONS}
                    onChange={setDispatchChoice}
                    testId="field-dispatch"
                  />
                </div>
                {dispatchChoice === 'TECHNICIAN' ? (
                  <div className="col-span-2">
                    <TechnicianPicker
                      city={values.city}
                      value={technicianId}
                      onChange={setTechnicianId}
                      error={technicianError}
                    />
                  </div>
                ) : null}
              </FormSection>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t border-line bg-card">
          <div className="mx-auto flex max-w-3xl items-center justify-end gap-2 px-8 py-3.5">
            <ButtonLink to="/tickets">Discard</ButtonLink>
            <Button
              type="submit"
              variant="primary"
              loading={create.isPending}
              data-testid="raise-ticket-submit"
            >
              Raise ticket
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
