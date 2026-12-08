import clsx from 'clsx';
import { LoaderCircle } from 'lucide-react';

export function Spinner({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <LoaderCircle
      size={size}
      strokeWidth={2}
      aria-hidden="true"
      className={clsx('shrink-0 animate-spin', className)}
    />
  );
}
