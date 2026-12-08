import { type ReactNode, useEffect } from 'react';
import { create } from 'zustand';

interface PageHeadingState {
  title: ReactNode;
  description: ReactNode;
}

/** The current page's title and one-line description, shown in the top bar. */
export const usePageHeadingStore = create<PageHeadingState>(() => ({
  title: null,
  description: null,
}));

/**
 * Put this page's title and description in the top bar while it is on screen. Pages do not
 * repeat them in their own body.
 */
export function usePageHeading(title: ReactNode, description?: ReactNode): void {
  useEffect(() => {
    usePageHeadingStore.setState({ title, description: description ?? null });
  }, [title, description]);
  useEffect(
    () => () => {
      usePageHeadingStore.setState({ title: null, description: null });
    },
    [],
  );
}
