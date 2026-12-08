import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClasses } from '@/components/ui/Button';
import { paths } from '@/lib/paths';

interface NotFoundPageProps {
  /** What is missing, when we know more than "this page". */
  text?: string;
}

export function NotFoundPage({
  text = 'This page does not exist. It may have moved, or the link may be wrong.',
}: NotFoundPageProps) {
  return (
    <main
      data-testid="not-found"
      className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center"
    >
      <div
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-full bg-sunken text-muted"
      >
        <Compass size={28} strokeWidth={2} />
      </div>
      <div>
        <h1 className="text-xl font-bold text-ink">Nothing here</h1>
        <p className="mt-1.5 text-body text-ink-soft">{text}</p>
      </div>
      <Link to={paths.tickets} className={buttonClasses({ variant: 'primary', size: 'lg' })}>
        Go to my tickets
      </Link>
    </main>
  );
}
