import { useEffect, useRef } from 'react';
import { toast } from '@/components/ui/toast';
import { plural } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useMyOffers } from '../queries';
import { useOfferQueue } from '../store';
import { OfferSheet } from './OfferSheet';

/**
 * Lives in the signed-in shell, above every screen. Shows the first queued offer and
 * keeps the queue honest against the server's list of offers that are still open.
 */
export function OfferHost() {
  const current = useOfferQueue((state) => state.queue[0]);
  const queued = useOfferQueue((state) => state.queue.length);
  const prune = useOfferQueue((state) => state.prune);
  const clear = useOfferQueue((state) => state.clear);
  const token = useSession((state) => state.token);
  const { data, dataUpdatedAt, isFetching } = useMyOffers();

  useEffect(() => {
    if (!data || isFetching) return;
    prune(new Set(data.items.map((offer) => offer.id)), dataUpdatedAt);
  }, [data, dataUpdatedAt, isFetching, prune]);

  // Offers that turn up in a refetch without having been pushed (made while the stream
  // was down) only appear under "Available jobs". Say so, wherever the technician is.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const ids = data.items.map((offer) => offer.id);
    const queuedIds = new Set(useOfferQueue.getState().queue.map((q) => q.offer.id));
    const previous = known.current;
    known.current = new Set(ids);
    // The first list of a session is what the Tickets tab opens on: no toast needed.
    if (!previous) return;
    const missed = ids.filter((id) => !previous.has(id) && !queuedIds.has(id)).length;
    if (missed > 0) {
      toast.info(`${plural(missed, 'new job')} waiting under Available jobs on the Tickets tab`);
    }
  }, [data]);

  // Offers belong to whoever was signed in when they arrived.
  useEffect(() => () => clear(), [token, clear]);

  if (!current) return null;
  return <OfferSheet key={current.offer.id} entry={current} waiting={queued - 1} />;
}
