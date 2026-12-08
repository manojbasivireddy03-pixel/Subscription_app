import { STAFF_ROLES, UpdateStaffBody, type StaffMember } from '@fsm/contract';
import { type FormEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, SwitchField, TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { ROLE_LABEL } from '@/lib/labels';
import { useUpdateStaff } from '../queries';

const LABELS = { name: 'Name', email: 'Work email', role: 'Role' };

export function EditStaffDialog({
  member,
  currentUserId,
  onClose,
}: {
  member: StaffMember;
  currentUserId: string | undefined;
  onClose: () => void;
}) {
  const update = useUpdateStaff();
  const formRef = useRef<HTMLFormElement>(null);
  const isSelf = member.id === currentUserId;
  const [values, setValues] = useState({
    name: member.name,
    email: member.email ?? '',
    role: member.role,
    active: member.active,
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  const set = <K extends keyof typeof values>(name: K, value: (typeof values)[K]) => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      const { [name]: _cleared, ...rest } = previous;
      return rest;
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    formRef.current = event.currentTarget;
    const parsed = UpdateStaffBody.safeParse(values);
    if (!parsed.success) {
      const next = zodFieldErrors(parsed.error, values, LABELS);
      setErrors(next);
      focusFirstError(formRef.current, next);
      return;
    }

    setErrors({});
    update.mutate(
      { id: member.id, body: parsed.data },
      {
        onSuccess: (saved) => {
          toast.success(`${saved.name} saved.`);
          onClose();
        },
        onError: (error) => {
          const next = serverFieldErrors(error);
          setErrors(next);
          focusFirstError(formRef.current, next);
        },
      },
    );
  };

  const hasFieldErrors = Object.keys(errors).length > 0;
  const blocking = member.active && !values.active;

  return (
    <Dialog
      title={`Edit ${member.name}`}
      description="Update their profile, role, or ability to sign in. Blocking an account signs them out without deleting their history."
      onClose={onClose}
      onSubmit={submit}
      testId="edit-staff-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            Discard
          </Button>
          <Button
            type="submit"
            variant={blocking ? 'danger' : 'primary'}
            loading={update.isPending}
            data-testid="edit-staff-submit"
          >
            {blocking ? 'Save and block' : 'Save changes'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {update.isError && !hasFieldErrors ? (
          <Notice tone="danger" role="alert">
            {errorMessage(update.error)}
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
          data-testid="edit-staff-name"
        />
        <TextField
          label={LABELS.email}
          name="email"
          type="email"
          inputMode="email"
          value={values.email}
          onChange={(event) => set('email', event.target.value)}
          error={errors.email}
          autoComplete="off"
          data-testid="edit-staff-email"
        />
        <SelectField
          label={LABELS.role}
          name="role"
          value={values.role}
          disabled={isSelf}
          onChange={(event) => {
            const role = STAFF_ROLES.find((option) => option === event.target.value);
            if (role) set('role', role);
          }}
          hint={
            isSelf
              ? 'You cannot change your own role. Ask another admin to make this change.'
              : 'Role permissions are configured below for everyone with this role.'
          }
          data-testid="edit-staff-role"
        >
          {STAFF_ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABEL[role]}
            </option>
          ))}
        </SelectField>
        <SwitchField
          label="Can sign in"
          name="active"
          description={
            isSelf
              ? 'You cannot block your own account.'
              : 'Turn off to block access immediately. Nothing is deleted.'
          }
          checked={values.active}
          disabled={isSelf}
          onChange={(event) => set('active', event.target.checked)}
          data-testid="edit-staff-active"
        />
      </div>
    </Dialog>
  );
}
