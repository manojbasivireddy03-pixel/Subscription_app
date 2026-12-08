const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids arrive as free text; Postgres rejects a non-UUID outright, so check before querying. */
export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
