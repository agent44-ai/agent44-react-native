import { createContext, useContext, useLayoutEffect } from 'react';

/** Lets a messenger tab's content hide the tab's title bar while it loads its first content. */
export const TabLoadingContext = createContext<((loading: boolean) => void) | undefined>(undefined);

/**
 * While [loading], the messenger tab this view is in shows only the view (its spinner), without
 * the title bar, which looks broken above a lone spinner. Outside a tab it does nothing.
 */
export function useTabLoading(loading: boolean): void {
  const setLoading = useContext(TabLoadingContext);
  useLayoutEffect(() => {
    setLoading?.(loading);
  }, [setLoading, loading]);
  useLayoutEffect(() => () => setLoading?.(false), [setLoading]);
}
