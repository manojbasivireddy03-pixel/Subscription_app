import { formatDate, PaymentMode, PLAN_LABEL, type TicketStatus, type Tone } from '@fsm/contract';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { ErrorState, Notice } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { BulkAssignDialog } from '@/features/tickets/components/BulkAssignDialog';
import { useTicket } from '@/features/tickets/queries';
import { routes } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatInr, formatPhone } from '@/lib/format';
import {
  PAYMENT_MODE_LABEL,
  PAYMENT_STATUS_LABEL,
  SUBSCRIPTION_STATUS_LABEL,
  TICKET_STATUS_NAME,
} from '@/lib/labels';
import { useCan } from '@/lib/permissions';
import { useSale, useUpdatePayment } from '../queries';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}

const TICKET_TONE: Record<TicketStatus, Tone> = {
  PENDING_DISPATCH: 'danger',
  OPEN: 'warning',
  ASSIGNED: 'progress',
  IN_PROGRESS: 'progress',
  IN_REVIEW: 'info',
  REWORK: 'danger',
  CLOSED: 'success',
  CANCELLED: 'neutral',
};

/** Tickets an admin can still (re)assign from the sale: nobody has accepted them. */
const NEEDS_TECHNICIAN = new Set<TicketStatus>(['PENDING_DISPATCH', 'OPEN']);

/** One sale: who bought, what, how it was paid, and each vehicle's subscription. */
export function SaleDialog({ saleId, onClose }: { saleId: number; onClose: () => void }) {
  const sale = useSale(saleId);
  const update = useUpdatePayment();
  const [mode, setMode] = useState<PaymentMode | ''>('');
  const [reference, setReference] = useState('');
  const [assigning, setAssigning] = useState(false);
  const canAssign = useCan(routes.tickets.bulkAssign);

  const markPaid = () => {
    if (!sale.data) return;
    update.mutate(
      {
        id: saleId,
        body: {
          status: 'PAID',
          ...(mode ? { mode } : {}),
          ...(reference.trim() ? { reference } : {}),
        },
      },
      { onSuccess: () => toast.success(`Sale ${saleId} marked paid.`) },
    );
  };

  const data = sale.data;
  const payment = data ? PAYMENT_STATUS_LABEL[data.paymentStatus] : null;
  const waiting = (data?.subscriptions ?? []).filter(
    (s) => s.ticketId !== null && s.ticketStatus !== null && NEEDS_TECHNICIAN.has(s.ticketStatus),
  );
  const unassigned = waiting.filter((s) => s.ticketStatus === 'PENDING_DISPATCH').length;
  // The site city lives on the tickets; one of them is enough to rank technicians.
  const siteTicket = useTicket(waiting[0]?.ticketId ?? null);
  const siteCity = siteTicket.data?.city ?? data?.customer.city ?? '';

  return (
    <Dialog
      title={`Sale ${saleId}`}
      description={data ? `${data.planName}, sold ${formatDateTime(data.createdAt)}` : undefined}
      onClose={onClose}
      size="lg"
      testId="sale-dialog"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {sale.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : sale.isError ? (
        <ErrorState
          error={sale.error}
          title="Could not load the sale"
          onRetry={() => void sale.refetch()}
        />
      ) : data && payment ? (
        <div className="space-y-6">
          <section>
            <h3 className="text-sm font-bold text-ink">Customer</h3>
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
              <Fact label="Name">{data.customer.name}</Fact>
              <Fact label="Company">{data.customer.companyName ?? '—'}</Fact>
              <Fact label="Phone">
                <span className="code-like">{formatPhone(data.customer.phone)}</span>
              </Fact>
              <Fact label="Email">{data.customer.email ?? '—'}</Fact>
              <Fact label="GSTIN">
                <span className="code-like">{data.customer.gstNumber ?? '—'}</span>
              </Fact>
              <Fact label="Address">
                {[
                  data.customer.streetAddress,
                  data.customer.city,
                  data.customer.state,
                  data.customer.pincode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Fact>
            </dl>
          </section>

          <section>
            <h3 className="text-sm font-bold text-ink">Payment</h3>
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              <Fact label="Total">
                <span className="code-like font-semibold">{formatInr(data.totalAmount)}</span>
              </Fact>
              <Fact label="Mode">{PAYMENT_MODE_LABEL[data.paymentMode]}</Fact>
              <Fact label="Reference">{data.paymentReference ?? '—'}</Fact>
              <Fact label="Status">
                <Badge tone={payment.tone}>{payment.label}</Badge>
              </Fact>
            </dl>
            {data.cgstAmount + data.sgstAmount > 0 || data.gstin ? (
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                <Fact label="Before tax">
                  <span className="code-like">
                    {formatInr(data.totalAmount - data.cgstAmount - data.sgstAmount)}
                  </span>
                </Fact>
                <Fact label="CGST">
                  <span className="code-like">{formatInr(data.cgstAmount)}</span>
                </Fact>
                <Fact label="SGST">
                  <span className="code-like">{formatInr(data.sgstAmount)}</span>
                </Fact>
                <Fact label="GSTIN">
                  <span className="code-like">{data.gstin ?? '—'}</span>
                </Fact>
              </dl>
            ) : null}
            {data.paymentStatus === 'PENDING' ? (
              <div className="mt-4 flex flex-wrap items-end gap-2.5 rounded-card bg-surface p-3">
                <SelectField
                  label="Paid by"
                  value={mode || data.paymentMode}
                  onChange={(event) =>
                    setMode(PaymentMode.safeParse(event.target.value).data ?? '')
                  }
                  wrapperClassName="w-40"
                  data-testid="sale-paid-mode"
                >
                  {PaymentMode.options.map((option) => (
                    <option key={option} value={option}>
                      {PAYMENT_MODE_LABEL[option]}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label="Reference"
                  optional
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="UTR, cheque no."
                  maxLength={80}
                  wrapperClassName="min-w-40 flex-1"
                  data-testid="sale-paid-reference"
                />
                <Button
                  variant="primary"
                  onClick={markPaid}
                  loading={update.isPending}
                  data-testid="sale-mark-paid"
                >
                  Mark paid
                </Button>
              </div>
            ) : null}
            {update.isError ? (
              <Notice tone="danger" role="alert">
                {errorMessage(update.error)}
              </Notice>
            ) : null}
          </section>

          {canAssign && waiting.length > 0 ? (
            <section
              className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/30 bg-danger-soft px-4 py-3"
              data-testid="sale-dispatch"
            >
              <p className="text-sm font-semibold text-danger">
                {unassigned > 0
                  ? `${unassigned} of ${data.subscriptions.length} vehicles need a technician.`
                  : `${waiting.length} vehicles are waiting for a technician to accept.`}
              </p>
              <Button
                variant="primary"
                onClick={() => setAssigning(true)}
                icon={<UserPlus size={16} strokeWidth={2} aria-hidden="true" />}
                data-testid="sale-assign-all"
              >
                {waiting.length === 1
                  ? 'Assign technician'
                  : `Assign technician to ${waiting.length} vehicles`}
              </Button>
            </section>
          ) : null}

          <section>
            <h3 className="text-sm font-bold text-ink">
              {data.planKind === 'DEVICE'
                ? `Vehicles (${data.subscriptions.length})`
                : 'Subscription'}
            </h3>
            <ul className="mt-2 divide-y divide-line rounded-card border border-line">
              {data.subscriptions.map((s) => {
                const status = SUBSCRIPTION_STATUS_LABEL[s.status];
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5"
                  >
                    <span className="code-like w-32 font-semibold text-ink">
                      {s.vehicleNumber ?? data.planName}
                    </span>
                    <Badge tone={status.tone}>{status.label}</Badge>
                    <span className="text-[13px] text-muted">
                      {s.startsOn && s.endsOn
                        ? `${formatDate(s.startsOn)} to ${formatDate(s.endsOn)}`
                        : s.startsOn
                          ? `From ${formatDate(s.startsOn)}, never expires`
                          : 'Starts when the installation is approved'}
                    </span>
                    {s.hardware ? (
                      <span className="text-[13px] text-muted">{PLAN_LABEL[s.hardware]}</span>
                    ) : null}
                    {s.ticketStatus ? (
                      <Badge tone={TICKET_TONE[s.ticketStatus]}>
                        {TICKET_STATUS_NAME[s.ticketStatus]}
                      </Badge>
                    ) : null}
                    {s.ticketId ? (
                      <Link
                        to={`/tickets/${s.ticketId}`}
                        className="ml-auto text-[13px] font-semibold text-brand-600 hover:underline"
                      >
                        Ticket {s.ticketId}
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          {data.notes ? (
            <section>
              <h3 className="text-sm font-bold text-ink">Notes</h3>
              <p className="mt-1 text-sm whitespace-pre-line text-ink-soft">{data.notes}</p>
            </section>
          ) : null}
        </div>
      ) : null}
      {assigning && data ? (
        <BulkAssignDialog
          ticketIds={waiting.map((s) => s.ticketId!)}
          city={siteCity}
          title={`Assign a technician to sale ${data.id}`}
          onClose={() => setAssigning(false)}
        />
      ) : null}
    </Dialog>
  );
}
