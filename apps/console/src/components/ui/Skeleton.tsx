import clsx from 'clsx';

/** Placeholder block shown while data loads. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={clsx('block animate-pulse rounded-md bg-sunken', className)}
    />
  );
}

/** A few text-shaped lines, for cards and panels. */
export function SkeletonLines({ lines = 3, className }: { lines?: number; className?: string }) {
  const widths = ['w-11/12', 'w-8/12', 'w-10/12', 'w-6/12', 'w-9/12'];
  return (
    <div className={clsx('space-y-2.5', className)} role="status" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={clsx('h-3.5', widths[i % widths.length])} />
      ))}
    </div>
  );
}
