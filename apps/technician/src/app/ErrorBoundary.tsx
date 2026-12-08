import { brand, telHref } from '@fsm/brand';
import { TriangleAlert } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useRouteError } from 'react-router-dom';
import { Button, ButtonLink } from '@/components/ui/Button';

/** What the technician sees if the app itself breaks: a way forward, not a stack trace. */
export function CrashScreen() {
  return (
    <div
      role="alert"
      className="mx-auto flex min-h-dvh w-full max-w-app flex-col items-center justify-center gap-4 bg-surface px-6 text-center"
    >
      <div
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-full bg-warning-soft text-warning"
      >
        <TriangleAlert size={28} strokeWidth={2} />
      </div>
      <div>
        <h1 className="text-xl font-bold text-ink">Something went wrong</h1>
        <p className="mt-1.5 text-body text-ink-soft">
          The app hit a problem it could not recover from. Your saved steps are safe. Reload to
          carry on.
        </p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2.5">
        <Button size="lg" fullWidth onClick={() => window.location.assign('/')}>
          Reload app
        </Button>
        <ButtonLink href={telHref(brand.supportPhone)} fullWidth>
          Call {brand.name} support
        </ButtonLink>
      </div>
    </div>
  );
}

interface BoundaryState {
  failed: boolean;
}

/** Catches render errors anywhere below it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled render error', error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? <CrashScreen /> : this.props.children;
  }
}

/** The router's own error element: loader/render errors inside a route. */
export function RouteError() {
  const error = useRouteError();
  console.error('Unhandled route error', error);
  return <CrashScreen />;
}
