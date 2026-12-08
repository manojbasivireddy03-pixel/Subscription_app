import type { MyTicketsQuery } from '@fsm/contract';

/**
 * Every query key in the app. Realtime events and mutations invalidate by these
 * prefixes, so a key defined anywhere else would silently go stale.
 */
export const qk = {
  config: ['config'] as const,

  me: ['me'] as const,
  stats: ['me', 'stats'] as const,

  offers: ['offers'] as const,

  notifications: ['notifications'] as const,

  tickets: {
    all: ['tickets'] as const,
    lists: ['tickets', 'list'] as const,
    list: (query: MyTicketsQuery) => ['tickets', 'list', query] as const,
    /** Prefix for everything about one ticket: its detail and its live device health. */
    one: (id: number) => ['tickets', 'one', id] as const,
    detail: (id: number) => ['tickets', 'one', id, 'detail'] as const,
    health: (id: number) => ['tickets', 'one', id, 'health'] as const,
  },

  inventory: {
    all: ['inventory'] as const,
    bucket: (bucket: 'held' | 'lost') => ['inventory', bucket] as const,
  },

  simulator: {
    all: ['simulator'] as const,
    device: (identifier: string) => ['simulator', identifier] as const,
  },
} as const;
