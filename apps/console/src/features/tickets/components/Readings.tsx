import clsx from 'clsx';
import type { Reading } from '../lib/health';

const TONE: Record<Reading['tone'], string> = {
  good: 'text-success',
  bad: 'text-danger',
  neutral: 'text-ink',
};

/** Telemetry as a grid of label over value. The wording carries the state; colour backs it up. */
export function Readings({
  readings,
  columns = 3,
  className,
}: {
  readings: Reading[];
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  return (
    <dl
      className={clsx(
        // As many columns as fit, up to roughly the number asked for, so values never squeeze.
        'grid gap-x-5 gap-y-3.5',
        columns === 2 && 'grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]',
        columns === 3 && 'grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]',
        columns === 4 && 'grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]',
        className,
      )}
    >
      {readings.map((reading) => (
        <div key={reading.key} className="min-w-0" data-reading={reading.key}>
          <dt className="text-[13px] text-muted">{reading.label}</dt>
          <dd
            className={clsx('code-like mt-0.5 text-sm font-bold break-words', TONE[reading.tone])}
            data-tone={reading.tone}
          >
            {reading.value}
          </dd>
          {reading.detail ? (
            <dd className="code-like text-[13px] break-words text-muted">{reading.detail}</dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
