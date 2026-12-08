import type { Offer } from '@fsm/contract';
import { create } from 'zustand';

export interface QueuedOffer {
  offer: Offer;
  /**
   * `push`: arrived live and must be answered (the sheet cannot be dismissed).
   * `manual`: the technician opened it from "Available jobs" and may simply close it.
   */
  source: 'push' | 'manual';
  /** When it entered the queue, to tell stale server lists from fresh ones. */
  receivedAt: number;
}

interface OfferQueueState {
  /** Offers waiting for an answer. The first one is on screen. */
  queue: QueuedOffer[];
  /** A live offer arrived: line it up behind any already showing. */
  push: (offer: Offer) => void;
  /** The technician tapped an available job: show it now. */
  open: (offer: Offer) => void;
  /** Drop an offer (answered, taken, cancelled, expired). True if it was queued. */
  remove: (offerId: string) => boolean;
  /**
   * Drop queued offers the server no longer lists. Only offers queued before
   * `fetchedAt` are judged, so a list fetched before an offer arrived cannot evict it.
   */
  prune: (liveOfferIds: ReadonlySet<string>, fetchedAt: number) => void;
  clear: () => void;
}

export const useOfferQueue = create<OfferQueueState>()((set, get) => ({
  queue: [],
  push: (offer) =>
    set((state) => {
      const existing = state.queue.find((q) => q.offer.id === offer.id);
      if (existing) {
        return {
          queue: state.queue.map((q) => (q.offer.id === offer.id ? { ...q, offer } : q)),
        };
      }
      return { queue: [...state.queue, { offer, source: 'push', receivedAt: Date.now() }] };
    }),
  open: (offer) =>
    set((state) => {
      const existing = state.queue.find((q) => q.offer.id === offer.id);
      const rest = state.queue.filter((q) => q.offer.id !== offer.id);
      const entry: QueuedOffer = existing
        ? { ...existing, offer }
        : { offer, source: 'manual', receivedAt: Date.now() };
      return { queue: [entry, ...rest] };
    }),
  remove: (offerId) => {
    const had = get().queue.some((q) => q.offer.id === offerId);
    if (had) set((state) => ({ queue: state.queue.filter((q) => q.offer.id !== offerId) }));
    return had;
  },
  prune: (liveOfferIds, fetchedAt) => {
    const keep = get().queue.filter(
      (q) => liveOfferIds.has(q.offer.id) || q.receivedAt >= fetchedAt,
    );
    if (keep.length !== get().queue.length) set({ queue: keep });
  },
  clear: () => set({ queue: [] }),
}));
