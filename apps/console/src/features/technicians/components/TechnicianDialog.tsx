import { CreateTechnicianBody, type Technician, UpdateTechnicianBody } from '@fsm/contract';
import { type FormEvent, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SwitchField, TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { plural } from '@/lib/format';
import { useCreateTechnician, useUpdateTechnician } from '../queries';

const LABELS = {
  name: 'Name',
  phone: 'Phone number',
  email: 'Email address',
  city: 'City',
  password: 'Password',
};

interface Values {
  name: string;
  phone: string;
  email: string;
  city: string;
  password: string;
  active: boolean;
}

/**
 * Onboard a technician, or change one. They sign in to the technician app with their phone
 * number (a texted code) or their email and a password.
 */
export function TechnicianDialog({
  technician,
  cities,
  onClose,
}: {
  /** Left out: add a new technician. */
  technician?: Technician | undefined;
  /** Cities already on the roster, offered as suggestions so spellings stay consistent. */
  cities: string[];
  onClose: () => void;
}) {
  const create = useCreateTechnician();
  const update = useUpdateTechnician();
  const mutation = technician ? update : create;
  const formRef = useRef<HTMLFormElement>(null);
  const cityListId = useId();
  const [values, setValues] = useState<Values>({
    name: technician?.name ?? '',
    phone: technician?.phone ?? '',
    email: technician?.email ?? '',
    city: technician?.city ?? '',
    password: '',
    active: technician?.active ?? true,
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  const set = <K extends keyof Values>(name: K, value: Values[K]) => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      const { [name]: _cleared, ...rest } = previous;
      return rest;
    });
  };

  const onError = (error: unknown) => {
    const next = serverFieldErrors(error);
    setErrors(next);
    focusFirstError(formRef.current, next);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    formRef.current = event.currentTarget;
    const { active, password, ...details } = values;

    if (!technician) {
      const input = { ...details, ...(password ? { password } : {}) };
      const parsed = CreateTechnicianBody.safeParse(input);
      if (!parsed.success) {
        const next = zodFieldErrors(parsed.error, values, LABELS);
        setErrors(next);
        focusFirstError(formRef.current, next);
        return;
      }
      setErrors({});
      create.mutate(parsed.data, {
        onSuccess: (created) => {
          toast.success(
            password
              ? `${created.name} added. They can sign in with their phone, or with their email and the password you set.`
              : `${created.name} added. They can sign in with their phone now.`,
          );
          onClose();
        },
        onError,
      });
      return;
    }

    // A technician added before emails were asked for may still have none.
    const input = { ...details, email: details.email.trim() || undefined, active };
    const parsed = UpdateTechnicianBody.safeParse(input);
    if (!parsed.success) {
      const next = zodFieldErrors(parsed.error, values, LABELS);
      setErrors(next);
      focusFirstError(formRef.current, next);
      return;
    }
    setErrors({});
    update.mutate(
      { id: technician.id, body: parsed.data },
      {
        onSuccess: (saved) => {
          toast.success(
            saved.active !== technician.active
              ? saved.active
                ? `${saved.name} can sign in again.`
                : `${saved.name} is blocked and signed out.`
              : `${saved.name} saved.`,
          );
          onClose();
        },
        onError,
      },
    );
  };

  const hasFieldErrors = Object.keys(errors).length > 0;
  const blocking = technician?.active === true && !values.active;
  const leftovers = technician
    ? [
        technician.openTickets + technician.inReviewTickets > 0
          ? plural(technician.openTickets + technician.inReviewTickets, 'open ticket')
          : null,
        technician.devicesHeld > 0 ? plural(technician.devicesHeld, 'device') : null,
      ].filter(Boolean)
    : [];

  return (
    <Dialog
      title={technician ? `Edit ${technician.name}` : 'Add technician'}
      description={
        technician
          ? 'Change their details or whether they can sign in. A new phone number or email takes effect at their next sign-in.'
          : 'They sign in to the technician app with their phone number, or with their email and a password, and get job offers for their city.'
      }
      onClose={onClose}
      onSubmit={submit}
      size="md"
      testId="technician-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>
            Discard
          </Button>
          <Button
            type="submit"
            variant={blocking ? 'danger' : 'primary'}
            loading={mutation.isPending}
            data-testid="technician-submit"
          >
            {technician ? (blocking ? 'Save and block' : 'Save changes') : 'Add technician'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        {mutation.isError && !hasFieldErrors ? (
          <Notice tone="danger" role="alert" className="col-span-2" data-testid="technician-error">
            {errorMessage(mutation.error)}
          </Notice>
        ) : null}
        <TextField
          label={LABELS.name}
          name="name"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
          placeholder="e.g. Ravi Shankar"
          autoComplete="off"
          data-autofocus
          wrapperClassName="col-span-2"
          data-testid="technician-name"
        />
        <TextField
          label={LABELS.phone}
          name="phone"
          type="tel"
          inputMode="numeric"
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          error={errors.phone}
          hint="10-digit mobile. Login codes are texted here."
          autoComplete="off"
          codeLike
          data-testid="technician-phone"
        />
        <TextField
          label={LABELS.city}
          name="city"
          value={values.city}
          onChange={(event) => set('city', event.target.value)}
          error={errors.city}
          hint="They are offered jobs raised in this city."
          list={cityListId}
          autoComplete="off"
          data-testid="technician-city"
        />
        <datalist id={cityListId}>
          {cities.map((city) => (
            <option key={city} value={city} />
          ))}
        </datalist>
        <TextField
          label={LABELS.email}
          name="email"
          type="email"
          inputMode="email"
          value={values.email}
          onChange={(event) => set('email', event.target.value)}
          error={errors.email}
          placeholder="name@example.com"
          hint="They can sign in with this and a password. Password reset links are emailed here."
          autoComplete="off"
          wrapperClassName="col-span-2"
          data-testid="technician-email"
        />
        {!technician ? (
          <TextField
            label={LABELS.password}
            name="password"
            type="password"
            optional
            autoComplete="new-password"
            value={values.password}
            onChange={(event) => set('password', event.target.value)}
            error={errors.password}
            hint="At least 10 characters. Lets them sign in with their email too. You can set or change it later with the key button."
            wrapperClassName="col-span-2"
            data-testid="technician-password"
          />
        ) : null}
        {technician ? (
          <>
            <SwitchField
              label="Can sign in"
              name="active"
              description="Turn off to block them: they are signed out at once and get no job offers. Nothing is deleted."
              checked={values.active}
              onChange={(event) => set('active', event.target.checked)}
              className="col-span-2"
              data-testid="technician-active"
            />
            {blocking && leftovers.length > 0 ? (
              <Notice tone="warning" className="col-span-2">
                They still have {leftovers.join(' and ')}. Reassign the tickets and take the devices
                back, or they will sit with a technician who cannot work on them.
              </Notice>
            ) : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
