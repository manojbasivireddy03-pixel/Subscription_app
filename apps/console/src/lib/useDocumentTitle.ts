import { brand } from '@fsm/brand';
import { useEffect } from 'react';

/** Browser tab title: "<page> - <console name>". */
export function useDocumentTitle(page?: string) {
  useEffect(() => {
    document.title = page ? `${page} - ${brand.consoleName}` : brand.consoleName;
  }, [page]);
}
