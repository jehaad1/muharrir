import { useMemo, useSyncExternalStore } from "react";

const QUERY = "(pointer: coarse)";

/**
 * Is the primary pointer coarse (a finger)? Drives touch-only UI: the MobileToolbar replaces the bubble toolbar.
 * `false` on the server and without `matchMedia`.
 */
export function useCoarsePointer(win: Window | null | undefined): boolean {
  const media = useMemo(() => (win?.matchMedia ? win.matchMedia(QUERY) : null), [win]);
  return useSyncExternalStore(
    (cb) => {
      media?.addEventListener("change", cb);
      return () => media?.removeEventListener("change", cb);
    },
    () => media?.matches ?? false,
    () => false,
  );
}
