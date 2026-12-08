import { PaymentStatus, type SaleListQuery } from '@fsm/contract';
import { Plus, Receipt, Search } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { ButtonLink } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { Page } from '@/components/ui/Page';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState } from '@/components/ui/States';
import {
  rowClass,
  SkeletonRows,
  Table,
  TableCard,
  TableMessage,
  Td,
  Th,
} from '@/components/ui/Table';
import { formatDay, formatInr, formatPhone } from '@/lib/format';
import { PAYMENT_MODE_LABEL, PAYMENT_STATUS_LABEL } from '@/lib/labels';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useUrlParams } from '@/lib/useUrlParams';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { SaleDialog } from '../components/SaleDialog';
import { useSales } from '../queries';

const PAGE_SIZE = 25;
const COLUMNS = 8;

/** Every sale, newest first. Sales and admins. */
export function SalesPage() {
  useDocumentTitle('Sales');
  const [search, setSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | ''>('');
  const [page, setPage] = useState(1);
  // In the address so an alert can link straight to one sale: /sales?sale=50012.
  const { params, update } = useUrlParams();
  const openId = Number(params.get('sale')) || null;
  const setOpenId = (id: number | null) => update({ sale: id === null ? undefined : String(id) });
  const q = useDebouncedValue(search.trim(), 300);

  const query: SaleListQuery = {
    page,
    pageSize: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
  };
  const list = useSales(query);
  const items = list.data?.items ?? [];
  const filtered = Boolean(q || paymentStatus);

  return (
    <Page
      fill
      testId="sales-page"
      title="Sales"
      description="Customers, the plan they bought and their vehicles. Each vehicle gets an installation ticket and a subscription."
      actions={
        <ButtonLink
          to="/sales/new"
          variant="primary"
          icon={<Plus size={16} strokeWidth={2} aria-hidden="true" />}
          data-testid="new-sale"
        >
          New sale
        </ButtonLink>
      }
      toolbar={
        <div className="flex flex-wrap items-end gap-2.5" role="search" aria-label="Filter sales">
          <TextField
            label="Search sales"
            hideLabel
            type="search"
            placeholder="Customer, phone or sale number"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
            wrapperClassName="min-w-56 flex-1 basis-56 max-w-80"
            data-testid="sales-search"
          />
          <SelectField
            label="Payment"
            hideLabel
            value={paymentStatus}
            onChange={(event) => {
              setPaymentStatus(PaymentStatus.safeParse(event.target.value).data ?? '');
              setPage(1);
            }}
            wrapperClassName="w-44"
            data-testid="sales-payment"
          >
            <option value="">Any payment</option>
            {PaymentStatus.options.map((status) => (
              <option key={status} value={status}>
                {PAYMENT_STATUS_LABEL[status].label}
              </option>
            ))}
          </SelectField>
        </div>
      }
    >
      <TableCard
        footer={
          list.data ? (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={list.data.total}
              onPageChange={setPage}
              noun="sales"
            />
          ) : undefined
        }
      >
        <Table
          aria-label="Sales"
          aria-busy={list.isFetching}
          className="min-w-[980px]"
          data-testid="sales-table"
        >
          <thead>
            <tr>
              <Th>Sale</Th>
              <Th>Customer</Th>
              <Th>Plan</Th>
              <Th className="text-right">Vehicles</Th>
              <Th className="text-right">Total</Th>
              <Th>Payment</Th>
              <Th>Sold by</Th>
              <Th>Date</Th>
            </tr>
          </thead>
          <tbody className={list.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            {list.isPending ? (
              <SkeletonRows columns={COLUMNS} rows={8} />
            ) : list.isError ? (
              <TableMessage columns={COLUMNS}>
                <ErrorState
                  error={list.error}
                  title="Could not load sales"
                  onRetry={() => void list.refetch()}
                />
              </TableMessage>
            ) : items.length === 0 ? (
              <TableMessage columns={COLUMNS}>
                <EmptyState
                  icon={Receipt}
                  title={filtered ? 'No sales match' : 'No sales yet'}
                  description={
                    filtered
                      ? 'Try another search.'
                      : 'Record the first sale with New sale: the customer, a plan and their vehicles.'
                  }
                />
              </TableMessage>
            ) : (
              items.map((sale) => {
                const payment = PAYMENT_STATUS_LABEL[sale.paymentStatus];
                return (
                  <tr
                    key={sale.id}
                    className={rowClass({ interactive: true })}
                    onClick={() => setOpenId(sale.id)}
                    data-testid={`sale-row-${sale.id}`}
                  >
                    <Td>
                      <button
                        type="button"
                        className="code-like font-semibold text-ink hover:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          setOpenId(sale.id);
                        }}
                      >
                        {sale.id}
                      </button>
                    </Td>
                    <Td>
                      <span className="font-semibold text-ink">{sale.customerName}</span>
                      <span className="code-like block text-[13px] text-muted">
                        {formatPhone(sale.customerPhone)}
                      </span>
                    </Td>
                    <Td className="text-ink-soft">{sale.planName}</Td>
                    <Td className="code-like text-right text-ink-soft">
                      {sale.planKind === 'DEVICE' ? sale.vehicleCount : '—'}
                    </Td>
                    <Td className="code-like text-right font-semibold text-ink">
                      {formatInr(sale.totalAmount)}
                    </Td>
                    <Td>
                      <Badge tone={payment.tone}>{payment.label}</Badge>
                      <span className="block text-[13px] text-muted">
                        {PAYMENT_MODE_LABEL[sale.paymentMode]}
                      </span>
                    </Td>
                    <Td className="text-ink-soft">{sale.soldByName ?? '—'}</Td>
                    <Td className="whitespace-nowrap text-ink-soft">{formatDay(sale.createdAt)}</Td>
                  </tr>
                );
              })
            )}
          </tbody>
        </Table>
      </TableCard>
      {openId !== null ? <SaleDialog saleId={openId} onClose={() => setOpenId(null)} /> : null}
    </Page>
  );
}
