import { formatAgo } from '@fsm/contract';
import { ChevronRight, ClipboardCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Page } from '@/components/ui/Page';
import { Skeleton } from '@/components/ui/Skeleton';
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
import { ticketKind } from '@/features/tickets/lib/ticketText';
import { formatDateTime, plural } from '@/lib/format';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { useOrderedReviewQueue } from '../queries';

const COLUMNS = 7;

export function ReviewQueuePage() {
  useDocumentTitle('Review queue');
  const navigate = useNavigate();
  const queue = useOrderedReviewQueue();
  const open = (id: number) => void navigate(`/reviews/${id}`);

  return (
    <Page
      fill
      testId="review-queue-page"
      title="Review queue"
      description={
        queue.isPending || queue.isError
          ? 'Submitted jobs waiting for a decision, longest wait first.'
          : queue.total === 0
            ? 'Submitted jobs land here for a decision before the device is activated.'
            : `${plural(queue.total, 'job')} waiting for a decision, longest wait first.`
      }
    >
      <TableCard>
        <Table aria-label="Review queue" className="min-w-[860px]" data-testid="review-queue-table">
          <thead>
            <tr>
              <Th>ID</Th>
              <Th>Vehicle</Th>
              <Th>Type and plan</Th>
              <Th>Technician</Th>
              <Th>City</Th>
              <Th>Waiting since</Th>
              <Th>
                <span className="sr-only">Open</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {queue.isPending ? (
              <SkeletonRows columns={COLUMNS} rows={6} />
            ) : queue.isError ? (
              <TableMessage columns={COLUMNS}>
                <ErrorState
                  error={queue.error}
                  title="Could not load the review queue"
                  onRetry={() => void queue.refetch()}
                />
              </TableMessage>
            ) : queue.entries.length === 0 ? (
              <TableMessage columns={COLUMNS}>
                <EmptyState
                  icon={ClipboardCheck}
                  title="The queue is clear"
                  description="When a technician submits a job, it appears here by itself."
                />
              </TableMessage>
            ) : (
              queue.entries.map(({ ticket, submittedAt, waitingKnown }) => (
                <tr
                  key={ticket.id}
                  className={rowClass({ interactive: true })}
                  onClick={() => open(ticket.id)}
                  data-testid={`review-row-${ticket.id}`}
                >
                  <Td className="code-like font-semibold">
                    <button
                      type="button"
                      className="rounded-sm text-brand-600 hover:underline"
                      aria-label={`Review ticket ${ticket.id}, ${ticket.vehicleNumber}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        open(ticket.id);
                      }}
                    >
                      {ticket.id}
                    </button>
                  </Td>
                  <Td className="code-like font-bold whitespace-nowrap">{ticket.vehicleNumber}</Td>
                  <Td className="whitespace-nowrap text-ink-soft">{ticketKind(ticket)}</Td>
                  <Td className="max-w-48 truncate text-ink-soft">
                    {ticket.assigneeName ?? 'Unknown'}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-soft">{ticket.city}</Td>
                  <Td className="whitespace-nowrap">
                    {submittedAt ? (
                      <>
                        <span className="font-semibold text-ink tabular-nums">
                          {formatAgo(submittedAt)}
                        </span>
                        <span className="ml-2 text-[13px] text-muted tabular-nums">
                          {formatDateTime(submittedAt)}
                        </span>
                      </>
                    ) : waitingKnown ? (
                      <span className="text-muted">Raised {formatAgo(ticket.createdAt)}</span>
                    ) : (
                      <Skeleton className="h-3.5 w-28" />
                    )}
                  </Td>
                  <Td align="right">
                    <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-600">
                      Review
                      <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
                    </span>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </TableCard>
    </Page>
  );
}
