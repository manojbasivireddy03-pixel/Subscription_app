import { type AnyColumn, type SQL, sql } from 'drizzle-orm';
import { fieldError } from './errors';

const MAX_PAGE = 1_000_000;

/** OFFSET of a page. Refuses page numbers no real list reaches before they overflow in SQL. */
export function pageOffset(query: { page: number; pageSize: number }): number {
  if (query.page > MAX_PAGE) throw fieldError('page', 'There are not that many pages');
  return (query.page - 1) * query.pageSize;
}

/** `%text%` with the user's own `%`, `_` and `\` treated literally. */
export const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/** City names are matched without regard to case or surrounding spaces. */
export const sameCity = (column: AnyColumn, city: string): SQL =>
  sql`lower(${column}) = ${city.trim().toLowerCase()}`;
