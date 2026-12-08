import { NewPassword, type Technician } from '@fsm/contract';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { errorMessage, serverFieldErrors } from '@/lib/errors';
import { formatPhone } from '@/lib/format';
import { useSetTechnicianPassword } from '../queries';

/** The admin types a technician's new password for email sign-in to the technician app. */
export function SetPasswordDialog({
  technician,
  onClose,
  onAddEmail,
}: {
  technician: Technician;
  onClose: () => void;
  /** Opens the edit dialog, for a technician with no email yet. */
  onAddEmail: () => void;
}) {
  const save = useSetTechnicianPassword();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [shown, setShown] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const email = technician.email;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = NewPassword.safeParse(password);
    const next: typeof errors = {};
    if (!parsed.success)
      next.password = parsed.error.issues[0]?.message ?? 'Choose a longer password';
    if (confirm !== password) next.confirm = 'The two passwords do not match';
    setErrors(next);
    if (next.password || next.confirm) return;
    save.mutate(
      { id: technician.id, password },
      {
        onSuccess: () => {
          toast.success(
            `Password changed. ${technician.name} signs in with ${email ?? 'their email'} and the new password.`,
          );
          onClose();
        },
        onError: (failure) => setErrors({ password: serverFieldErrors(failure).password }),
      },
    );
  };

  return (
    <Dialog
      title={`Change password for ${technician.name}`}
      description="They use it with their email address to sign in to the technician app. Their phone code sign-in keeps working. Tell them the new password yourself."
      onClose={onClose}
      onSubmit={email ? submit : undefined}
      size="md"
      testId="set-password-dialog"
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          {email ? (
            <Button
              type="submit"
              variant="primary"
              loading={save.isPending}
              data-testid="set-password-submit"
            >
              Save password
            </Button>
          ) : (
            <Button variant="primary" onClick={onAddEmail} data-testid="set-password-add-email">
              Add email address
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-4 rounded-card border border-line bg-surface px-4 py-3">
          <div>
            <dt className="text-[12px] font-semibold tracking-wide text-muted uppercase">
              Technician
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-ink">{technician.name}</dd>
            <dd className="code-like text-[13px] text-muted">{formatPhone(technician.phone)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[12px] font-semibold tracking-wide text-muted uppercase">
              Signs in with
            </dt>
            <dd className="mt-0.5 truncate text-sm font-semibold text-ink">
              {email ?? <span className="text-danger">No email address</span>}
            </dd>
          </div>
        </dl>

        {email ? (
          <>
            {save.isError && !errors.password ? (
              <Notice tone="danger" role="alert">
                {errorMessage(save.error)}
              </Notice>
            ) : null}
            <TextField
              label="New password"
              name="password"
              type={shown ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setErrors({});
              }}
              error={errors.password}
              hint="At least 10 characters."
              data-autofocus
              data-testid="set-password-new"
            />
            <TextField
              label="Type it again"
              name="confirm"
              type={shown ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => {
                setConfirm(event.target.value);
                setErrors({});
              }}
              error={errors.confirm}
              data-testid="set-password-confirm"
            />
            <label className="flex items-center gap-2 text-[13px] text-ink-soft">
              <input
                type="checkbox"
                checked={shown}
                onChange={(event) => setShown(event.target.checked)}
                className="size-4 accent-brand-600"
              />
              Show password
            </label>
          </>
        ) : (
          <Notice tone="warning">
            {technician.name} has no email address yet, so they cannot sign in with a password. Add
            their email first.
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
