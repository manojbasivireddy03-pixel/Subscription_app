import { Compass, TriangleAlert } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/States';

export function NotFoundPage() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <EmptyState
        icon={Compass}
        title="There is no page at this address"
        description="The link may be old or mistyped."
        action={<ButtonLink to="/">Go to dashboard</ButtonLink>}
      />
    </div>
  );
}

/** Last-resort screen if a page throws while rendering. */
export function RouteErrorPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface p-8">
      <EmptyState
        icon={TriangleAlert}
        title="This page stopped working"
        description="Reload to carry on. If it keeps happening, tell your admin what you were doing."
        action={
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload page
          </Button>
        }
      />
    </div>
  );
}
