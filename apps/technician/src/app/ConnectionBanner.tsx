import { RefreshCw, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useConnection, useOnline } from '@/lib/connection';

/** A brief stream hiccup is not worth a banner; only show one that lasts. */
const RECONNECT_GRACE_MS = 2500;

export type ConnectionProblem = 'offline' | 'reconnecting' | null;

/** What, if anything, is wrong with the connection right now. */
export function useConnectionProblem(): ConnectionProblem {
  const online = useOnline();
  const stream = useConnection((state) => state.stream);
  const streamDown = stream === 'connecting' || stream === 'closed';
  const [lingering, setLingering] = useState(false);

  useEffect(() => {
    if (!streamDown) return;
    const timer = window.setTimeout(() => setLingering(true), RECONNECT_GRACE_MS);
    return () => {
      window.clearTimeout(timer);
      setLingering(false);
    };
  }, [streamDown]);

  if (!online) return 'offline';
  if (streamDown && lingering) return 'reconnecting';
  return null;
}

/** The slim strip above every screen while offline or while live updates reconnect. */
export function ConnectionBanner({ problem }: { problem: ConnectionProblem }) {
  if (!problem) return null;
  const offline = problem === 'offline';
  return (
    <div
      role="status"
      data-testid="connection-banner"
      data-state={problem}
      className={'sticky top-0 z-30 pt-safe text-white ' + (offline ? 'bg-ink' : 'bg-warning')}
    >
      <div className="flex h-8 items-center justify-center gap-2 px-3 text-label font-semibold">
        {offline ? (
          <WifiOff size={16} strokeWidth={2} aria-hidden="true" />
        ) : (
          <RefreshCw size={16} strokeWidth={2} aria-hidden="true" className="animate-spin" />
        )}
        <span className="truncate">
          {offline
            ? 'You are offline. Showing the last loaded data'
            : 'Reconnecting to live updates'}
        </span>
      </div>
    </div>
  );
}
