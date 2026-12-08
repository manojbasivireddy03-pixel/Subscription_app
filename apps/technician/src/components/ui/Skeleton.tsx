import clsx from 'clsx';

/** A grey block that stands in for content while it loads. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={clsx('animate-pulse rounded-md bg-sunken', className)} />
  );
}

/** Wraps a group of skeletons so assistive tech hears "loading" once. */
export function LoadingRegion({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-label={label} aria-busy="true">
      {children}
    </div>
  );
}
