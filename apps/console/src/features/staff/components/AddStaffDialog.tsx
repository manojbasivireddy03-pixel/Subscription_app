import { CreateStaffBody, CreateTechnicianBody, Role, type Role as RoleType } from '@fsm/contract';
import { type FormEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { ROLE_LABEL } from '@/lib/labels';
import { useCreateTechnician } from '@/features/technicians/queries';
import { useCreateStaff } from '../queries';

const LABELS = {
  name: 'Name',
  email: 'Work email',
  role: 'Role',
  password: 'Initial password',
  phone: 'Phone number',
  city: 'City',
};

/** What each role is for, said where the admin chooses it. */
const ROLE_HINT: Record<RoleType, string> = {
  TECHNICIAN: 'Works in the technician app and receives job offers for their city.',
  SALES: 'Raises tickets, dispatches jobs, and manages sales.',
  ADMIN: 'Manages reviews, technicians, inventory, staff and role permissions.',
};

interface Values {
  name: string;
  email: string;
  role: RoleType;
  password: string;
  phone: string;
  city: string;
}

/** Create a console user or onboard a technician in one place. */
export function AddStaffDialog({ onClose }: { onClose: () => void }) {
  const createStaff = useCreateStaff();
  const createTechnician = useCreateTechnician();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({
    name: '',
    email: '',
    role: 'SALES',
    password: '',
    phone: '',
    city: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  const creatingTechnician = values.role === 'TECHNICIAN';
  const isPending = creatingTechnician ? createTechnician.isPending : createStaff.isPending;
  const error = creatingTechnician ? createTechnician.error : createStaff.error;
  const isError = creatingTechnician ? createTechnician.isError : createStaff.isError;

  const set = <K extends keyof Values>(name: K, value: Values[K]) => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      const { [name]: _cleared, ...rest } = previous;
      return rest;
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    formRef.current = form;
    if (creatingTechnician) {
      const { password, ...details } = values;
      const parsed = CreateTechnicianBody.safeParse({
        ...details,
        ...(password ? { password } : {}),
      });
      if (!parsed.success) {
        const next = zodFieldErrors(parsed.error, values, LABELS);
        setErrors(next);
        focusFirstError(form, next);
        return;
      }
      setErrors({});
      createTechnician.mutate(parsed.data, {
        onSuccess: (member) => {
          toast.success(`${member.name} added to the technician roster.`);
          onClose();
        },
        onError: (saveError) => {
          const next = serverFieldErrors(saveError);
          setErrors(next);
          focusFirstError(formRef.current, next);
        },
      });
      return;
    }

    const parsed = CreateStaffBody.safeParse(values);
    if (!parsed.success) {
      const next = zodFieldErrors(parsed.error, values, LABELS);
      setErrors(next);
      focusFirstError(form, next);
      return;
    }
    setErrors({});
    createStaff.mutate(parsed.data, {
      onSuccess: (member) => {
        toast.success(`${member.name} added. They can sign in to the console now.`);
        onClose();
      },
      onError: (error) => {
        const next = serverFieldErrors(error);
        setErrors(next);
        focusFirstError(formRef.current, next);
      },
    });
  };

  const hasFieldErrors = Object.keys(errors).length > 0;
  const title = creatingTechnician ? 'Add technician' : 'Add staff member';

  return (
    <Dialog
      title={title}
      description={
        creatingTechnician
          ? 'Technicians sign in with their phone, or with email and a password, and receive job offers for their city.'
          : 'They sign in to the console with this email and initial password, then choose a password of their own.'
      }
      onClose={onClose}
      onSubmit={submit}
      testId="staff-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={isPending}>
            Discard
          </Button>
          <Button type="submit" variant="primary" loading={isPending} data-testid="staff-submit">
            {title}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {isError && !hasFieldErrors ? (
          <Notice tone="danger" role="alert" data-testid="staff-error">
            {errorMessage(error)}
          </Notice>
        ) : null}
        <TextField
          label={LABELS.name}
          name="name"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
          autoComplete="off"
          data-autofocus
          data-testid="staff-name"
        />
        <SelectField
          label={LABELS.role}
          name="role"
          value={values.role}
          onChange={(event) => {
            const role = Role.options.find((option) => option === event.target.value);
            if (role) set('role', role);
          }}
          error={errors.role}
          hint={ROLE_HINT[values.role]}
          data-testid="staff-role"
        >
          {Role.options.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABEL[role]}
            </option>
          ))}
        </SelectField>
        {creatingTechnician ? (
          <>
            <TextField
              label={LABELS.phone}
              name="phone"
              type="tel"
              inputMode="numeric"
              value={values.phone}
              onChange={(event) => set('phone', event.target.value)}
              error={errors.phone}
              hint="Job and sign-in codes are sent to this number."
              autoComplete="off"
              data-testid="staff-phone"
            />
            <TextField
              label={LABELS.city}
              name="city"
              value={values.city}
              onChange={(event) => set('city', event.target.value)}
              error={errors.city}
              hint="They receive job offers for this city."
              autoComplete="off"
              data-testid="staff-city"
            />
            <TextField
              label={LABELS.email}
              name="email"
              type="email"
              inputMode="email"
              value={values.email}
              onChange={(event) => set('email', event.target.value)}
              error={errors.email}
              hint="Used for email sign-in and password reset."
              autoComplete="off"
              data-testid="staff-email"
              wrapperClassName="col-span-2"
            />
          </>
        ) : (
          <TextField
            label={LABELS.email}
            name="email"
            type="email"
            inputMode="email"
            value={values.email}
            onChange={(event) => set('email', event.target.value)}
            error={errors.email}
            hint="They sign in with this address."
            autoComplete="off"
            data-testid="staff-email"
          />
        )}
        <TextField
          label={LABELS.password}
          name="password"
          type="password"
          optional={creatingTechnician}
          value={values.password}
          onChange={(event) => set('password', event.target.value)}
          error={errors.password}
          hint={
            creatingTechnician
              ? 'Optional. At least 10 characters; allows email sign-in.'
              : 'At least 10 characters. Pass it on privately; they change it after signing in.'
          }
          autoComplete="new-password"
          data-testid="staff-password"
        />
      </div>
    </Dialog>
  );
}
