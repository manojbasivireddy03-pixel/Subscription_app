import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export type UrlPatch = Record<string, string | undefined>;

/**
 * Query-string state for filters. Reads come from React Router as usual; writes start
 * from the address bar as it is right now, not from the last render. Router updates are
 * transitions, so two changes in quick succession (a fast typist, an automated test) would
 * otherwise both start from the same stale value and the first one would be lost.
 */
export function useUrlParams() {
  const [params, setParams] = useSearchParams();

  const update = useCallback(
    (patch: UrlPatch) => {
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === '') next.delete(key);
        else next.set(key, value);
      }
      setParams(next, { replace: true });
    },
    [setParams],
  );

  const clear = useCallback(() => setParams({}, { replace: true }), [setParams]);

  return { params, update, clear };
}
