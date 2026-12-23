import { useSyncExternalStore } from "react";

const subscribe = (): (() => void) => () => undefined;

/**
 * `true` while the server renders and during the hydration render, `false` for a plain client render and after
 * hydration. Lets a component emit server markup that the client reproduces exactly, then drop it.
 */
export function useHydrating(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  );
}
