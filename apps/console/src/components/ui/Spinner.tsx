import clsx from 'clsx';
import { LoaderCircle } from 'lucide-react';

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <LoaderCircle
      size={size}
      strokeWidth={2}
      aria-hidden="true"
      className={clsx('animate-spin', className)}
    />
  );
}
