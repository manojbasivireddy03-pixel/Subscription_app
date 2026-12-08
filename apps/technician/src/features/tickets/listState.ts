import { paths } from '@/lib/paths';

/**
 * The ticket list keeps its tab, search, filters and sort in its URL. This remembers
 * that URL so "back" from a ticket returns to the same view rather than a reset list.
 */
let lastSearch = '';

export function rememberTicketListSearch(search: string): void {
  lastSearch = search;
}

export function ticketListPath(): string {
  return `${paths.tickets}${lastSearch}`;
}
