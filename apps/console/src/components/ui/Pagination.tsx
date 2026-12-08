import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

/** "26 to 50 of 132" with previous / next. Hidden when there is nothing to page through. */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  noun,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  /** Plural noun for the count, e.g. "tickets". */
  noun: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-4 px-5 py-2.5 text-[13px] text-muted"
    >
      <p className="tabular-nums" data-testid="pagination-summary">
        {total === 0 ? `No ${noun}` : `${from} to ${to} of ${total} ${noun}`}
      </p>
      <div className="flex items-center gap-2">
        <span className="tabular-nums">
          Page {page} of {pages}
        </span>
        <Button
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          data-testid="pagination-prev"
          icon={<ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />}
        >
          Previous
        </Button>
        <Button
          size="sm"
          disabled={page >= pages}
          onClick={() => onPageChange(page + 1)}
          data-testid="pagination-next"
        >
          Next
          <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
