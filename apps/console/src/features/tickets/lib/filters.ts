import { Plan, SortOrder, TicketStatus, type TicketListQuery, TicketType } from '@fsm/contract';
import { useCallback, useMemo } from 'react';
import { type UrlPatch, useUrlParams } from '@/lib/useUrlParams';

export const TICKETS_PAGE_SIZE = 25;

export interface TicketFilters {
  q: string;
  status: TicketStatus | undefined;
  type: TicketType | undefined;
  plan: Plan | undefined;
  city: string;
  sort: SortDirection;
  page: number;
}
export type SortDirection = (typeof SortOrder.options)[number];

function parseFilters(params: URLSearchParams): TicketFilters {
  const page = Number(params.get('page'));
  return {
    q: params.get('q') ?? '',
    status: TicketStatus.safeParse(params.get('status')).data,
    type: TicketType.safeParse(params.get('type')).data,
    plan: Plan.safeParse(params.get('plan')).data,
    city: params.get('city') ?? '',
    sort: SortOrder.safeParse(params.get('sort')).data ?? 'desc',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/**
 * Ticket list filters live in the URL, so a filtered list can be linked to (the dashboard
 * tiles do) and survives opening and closing the drawer.
 */
export function useTicketFilters() {
  const { params, update: updateUrl, clear } = useUrlParams();
  const filters = useMemo(() => parseFilters(params), [params]);

  const update = useCallback(
    (patch: Partial<TicketFilters>) => {
      const next: UrlPatch = {};
      if ('q' in patch) next.q = patch.q;
      if ('status' in patch) next.status = patch.status;
      if ('type' in patch) next.type = patch.type;
      if ('plan' in patch) next.plan = patch.plan;
      if ('city' in patch) next.city = patch.city;
      if ('sort' in patch) next.sort = patch.sort === 'desc' ? undefined : patch.sort;
      // Any change other than paging starts again from the first page.
      next.page = patch.page !== undefined && patch.page > 1 ? String(patch.page) : undefined;
      updateUrl(next);
    },
    [updateUrl],
  );

  const query: TicketListQuery = useMemo(
    () => ({
      ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.plan ? { plan: filters.plan } : {}),
      ...(filters.city.trim() ? { city: filters.city.trim() } : {}),
      sort: filters.sort,
      page: filters.page,
      pageSize: TICKETS_PAGE_SIZE,
    }),
    [filters],
  );

  const active =
    filters.q !== '' ||
    filters.status !== undefined ||
    filters.type !== undefined ||
    filters.plan !== undefined ||
    filters.city !== '';

  return { filters, query, update, clear, active };
}
