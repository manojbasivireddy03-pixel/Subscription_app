import type {
  DeviceStatus,
  DeviceType,
  CustomerUserListQuery,
  SaleListQuery,
  SubscriptionListQuery,
  TicketListQuery,
} from '@fsm/contract';

export interface DeviceListFilters {
  q?: string;
  type?: DeviceType;
  status?: DeviceStatus;
  holderId?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Every query key in the console. Keys nest so one invalidation can cover a family:
 * `tickets.detail(id)` is a prefix of that ticket's offers and device health.
 */
export const queryKeys = {
  config: ['config'] as const,
  me: ['me'] as const,
  notifications: ['notifications'] as const,
  dashboard: {
    all: ['dashboard'] as const,
    summary: ['dashboard', 'summary'] as const,
  },
  tickets: {
    all: ['tickets'] as const,
    lists: ['tickets', 'list'] as const,
    list: (query: TicketListQuery) => ['tickets', 'list', query] as const,
    details: ['tickets', 'detail'] as const,
    detail: (id: number) => ['tickets', 'detail', id] as const,
    offers: (id: number) => ['tickets', 'detail', id, 'offers'] as const,
    deviceHealth: (id: number) => ['tickets', 'detail', id, 'device-health'] as const,
  },
  technicians: {
    all: ['technicians'] as const,
    list: ['technicians', 'list'] as const,
    /** The admin's roster, blocked technicians included. */
    roster: ['technicians', 'roster'] as const,
  },
  staff: {
    all: ['staff'] as const,
    list: ['staff', 'list'] as const,
    permissions: ['staff', 'permissions'] as const,
  },
  devices: {
    all: ['devices'] as const,
    list: (filters: DeviceListFilters) => ['devices', 'list', filters] as const,
  },
  stock: {
    all: ['stock'] as const,
    models: (q?: string) => ['stock', 'models', q ?? ''] as const,
  },
  plans: {
    all: ['plans'] as const,
    list: (activeOnly: boolean) => ['plans', 'list', { activeOnly }] as const,
  },
  customers: {
    all: ['customers'] as const,
    search: (q: string) => ['customers', 'search', q] as const,
    options: ['customers', 'options'] as const,
  },
  customerUsers: {
    all: ['customer-users'] as const,
    list: (query: CustomerUserListQuery) => ['customer-users', 'list', query] as const,
    seats: (customerId: string) => ['customer-users', 'seats', customerId] as const,
  },
  sales: {
    all: ['sales'] as const,
    list: (query: SaleListQuery) => ['sales', 'list', query] as const,
    detail: (id: number) => ['sales', 'detail', id] as const,
  },
  subscriptions: {
    all: ['subscriptions'] as const,
    list: (query: SubscriptionListQuery) => ['subscriptions', 'list', query] as const,
  },
  simulator: {
    all: ['simulator'] as const,
    device: (identifier: string) => ['simulator', 'device', identifier] as const,
  },
};
