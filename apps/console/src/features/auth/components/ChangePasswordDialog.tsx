import { ApiError, ChangePasswordBody } from '@fsm/contract';
import { type FormEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { type FieldErrors, focusFirstError, zodFieldErrors } from '@/lib/forms';
import { useChangePassword } from '../queries';

const LABELS = {
  currentPassword: 'Current password',
  newPassword: 'New password',
  confirmPassword: 'Repeat new password',
};

type Values = Record<keyof typeof LABELS, string>;

/** A wrong current password belongs under that field, not in a banner. */
function refusalFields(error: unknown): FieldErrors {
  if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
    return { currentPassword: 'This is not your current password' };
  }
  return serverFieldErrors(error);
}

/** The signed-in member of staff replaces their own password. */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const change = useChangePassword();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  const set = (name: keyof Values, value: string) => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      const { [name]: _cleared, ...rest } = previous;
      return rest;
    });
  };

  const validate = (): FieldErrors => {
    const parsed = ChangePasswordBody.safeParse(values);
    const next = parsed.success ? {} : zodFieldErrors(parsed.error, values, LABELS);
    if (!next.newPassword && values.confirmPassword !== values.newPassword) {
      next.confirmPassword = 'The two new passwords do not match';
    }
    return next;
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    formRef.current = form;
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(form, next);
      return;
    }
    const { currentPassword, newPassword } = values;
    change.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          toast.success('Password changed. Use the new one next time you sign in.');
          onClose();
        },
        onError: (error) => {
          const refused = refusalFields(error);
          setErrors(refused);
          focusFirstError(formRef.current, refused);
        },
      },
    );
  };

  const hasFieldErrors = Object.keys(errors).length > 0;

  return (
    <Dialog
      title="Change password"
      description="You stay signed in here. Other devices keep working until their session ends."
      onClose={onClose}
      onSubmit={submit}
      testId="password-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={change.isPending}>
            Discard
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={change.isPending}
            data-testid="password-submit"
          >
            Change password
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {change.isError && !hasFieldErrors ? (
          <Notice tone="danger" role="alert" data-testid="password-error">
            {errorMessage(change.error)}
          </Notice>
        ) : null}
        <TextField
          label={LABELS.currentPassword}
          name="currentPassword"
          type="password"
          value={values.currentPassword}
          onChange={(event) => set('currentPassword', event.target.value)}
          error={errors.currentPassword}
          autoComplete="current-password"
          data-autofocus
          data-testid="password-current"
        />
        <TextField
          label={LABELS.newPassword}
          name="newPassword"
          type="password"
          value={values.newPassword}
          onChange={(event) => set('newPassword', event.target.value)}
          error={errors.newPassword}
          hint="At least 10 characters."
          autoComplete="new-password"
          data-testid="password-new"
        />
        <TextField
          label={LABELS.confirmPassword}
          name="confirmPassword"
          type="password"
          value={values.confirmPassword}
          onChange={(event) => set('confirmPassword', event.target.value)}
          error={errors.confirmPassword}
          autoComplete="new-password"
          data-testid="password-confirm"
        />
      </div>
    </Dialog>
  );
}
