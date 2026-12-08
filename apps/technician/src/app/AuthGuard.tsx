import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { OfferHost } from '@/features/offers/components/OfferHost';
import { useMe } from '@/features/account/queries';
import { paths } from '@/lib/paths';
import { useHasPermission } from '@/lib/permissions';
import { useSession } from '@/lib/session';
import { useRealtime } from './useRealtime';

/** Everything a signed-in technician needs running behind whatever screen is open. */
function SignedIn() {
  useMe();
  const canWork = useHasPermission('field.jobs');
  useRealtime(canWork);
  return (
    <>
      <Outlet />
      {canWork ? <OfferHost /> : null}
    </>
  );
}

/** Sends signed-out visitors to the login screen and remembers where they were going. */
export function AuthGuard() {
  const token = useSession((state) => state.token);
  const location = useLocation();
  if (!token) {
    return (
      <Navigate
        to={paths.login}
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return <SignedIn />;
}
