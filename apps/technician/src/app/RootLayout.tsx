import { useEffect } from 'react';
import { Outlet, ScrollRestoration } from 'react-router-dom';
import { ConnectionBanner, useConnectionProblem } from './ConnectionBanner';

/**
 * The phone column. On a wide screen the app stays a centred 480 px column on the
 * surface colour; everything fixed or sticky lines up with it.
 */
export function RootLayout() {
  const problem = useConnectionProblem();

  // Sticky headers and toasts sit below the connection banner while it is showing.
  // The variable lives on the root element because toasts render outside this column.
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--banner-h',
      problem ? 'calc(2rem + env(safe-area-inset-top))' : '0px',
    );
  }, [problem]);

  return (
    <div
      data-banner={problem ? 'true' : 'false'}
      className="group/frame relative mx-auto flex min-h-dvh w-full max-w-app flex-col bg-surface min-[481px]:shadow-raised"
    >
      <ConnectionBanner problem={problem} />
      <Outlet />
      <ScrollRestoration />
    </div>
  );
}
