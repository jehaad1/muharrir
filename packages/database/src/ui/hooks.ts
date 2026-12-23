import type { Store } from "@muharrir/core";
import { rectOf } from "@muharrir/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { DatabaseAdapter, SchemaState } from "../adapter.ts";
import type { RowPage, RowQuery } from "../model.ts";

/** Subscribe to a store (stable snapshots, like `useSyncExternalStore` needs). */
export function useStoreValue<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** The schema of a database (reactive). */
export function useSchemaState(adapter: DatabaseAdapter, databaseId: string): SchemaState {
  const store = useMemo(() => adapter.schema(databaseId), [adapter, databaseId]);
  return useStoreValue(store);
}

/** Rows state of {@link useRows}. */
export interface RowsState {
  /** The latest page; kept while a new query loads (no flash of emptiness when filtering). */
  readonly page: RowPage | null;
  readonly loading: boolean;
}

/**
 * One reactive page of rows. The query is compared by value (a view re-renders constantly; the adapter must not be
 * re-subscribed each time) and the previous page stays visible while the next one loads.
 */
export function useRows(adapter: DatabaseAdapter, databaseId: string, query: RowQuery): RowsState {
  const key = JSON.stringify(query);
  const stable = useRef<{ key: string; query: RowQuery }>({ key, query });
  if (stable.current.key !== key) stable.current = { key, query };
  const stableQuery = stable.current.query;
  const store = useMemo(
    () => adapter.rows(databaseId, stableQuery),
    [adapter, databaseId, stableQuery],
  );
  const snapshot = useStoreValue(store);
  const last = useRef<RowPage | null>(null);
  if (snapshot !== "loading") last.current = snapshot;
  return {
    page: snapshot === "loading" ? last.current : snapshot,
    loading: snapshot === "loading",
  };
}

/** A clock that ticks once a minute (relative date filters and "today" markers stay right on a long-lived page). */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return Math.floor(now / 60_000) * 60_000;
}

/** Viewport height / width of an element, from a ResizeObserver (no layout reads: docs/internals/geometry.md). */
export function useSize(el: HTMLElement | null): {
  readonly width: number;
  readonly height: number;
} {
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Measured at once, before the browser draws: the observer answers a frame later, and a view that lays itself out by
  // its size would be seen changing.
  useLayoutEffect(() => {
    if (!el) return;
    const win = el.ownerDocument.defaultView;
    if (!win || !("ResizeObserver" in win)) {
      setSize({ width: 800, height: 480 });
      return;
    }
    const take = (width: number, height: number): void =>
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
    const style = win.getComputedStyle(el);
    const px = (v: string): number => Number.parseFloat(v) || 0;
    const box = rectOf(el);
    const inner = (size: number, ...edges: readonly string[]): number =>
      Math.max(0, size - edges.reduce((sum, edge) => sum + px(edge), 0));
    take(
      inner(
        box.width,
        style.paddingLeft,
        style.paddingRight,
        style.borderLeftWidth,
        style.borderRightWidth,
      ),
      inner(
        box.height,
        style.paddingTop,
        style.paddingBottom,
        style.borderTopWidth,
        style.borderBottomWidth,
      ),
    );
    const observer = new win.ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) take(box.width, box.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return size;
}

/** Titles of linked rows, fetched lazily through `adapter.titles` (relation cells show titles, never ids). */
export interface TitleCache {
  /** Cached title of a row (`null` until fetched, or when the row no longer exists). */
  readonly titleOf: (databaseId: string, rowId: string) => string | null;
  /** Ask for titles that are not cached yet (batched, at most one request per id). */
  readonly request: (databaseId: string, rowIds: readonly string[]) => void;
  /** Remember titles the caller already knows (the relation picker has just listed them). */
  readonly remember: (databaseId: string, titles: Readonly<Record<string, string>>) => void;
  /** Changes whenever the cache does: memo dependencies for anything derived from `titleOf`. */
  readonly version: number;
}

/** The title cache of one mounted database (state is per component: two databases on a page never share it). */
export function useTitleCache(adapter: DatabaseAdapter): TitleCache {
  const known = useRef(new Map<string, string>());
  const asked = useRef(new Set<string>());
  const [version, setVersion] = useState(0);
  // A different adapter is a different data source.
  const owner = useRef(adapter);
  if (owner.current !== adapter) {
    owner.current = adapter;
    known.current = new Map();
    asked.current = new Set();
  }
  const request = useCallback(
    (databaseId: string, rowIds: readonly string[]): void => {
      if (!adapter.titles) return;
      const fresh = rowIds.filter((id) => !asked.current.has(`${databaseId}\u0000${id}`));
      if (fresh.length === 0) return;
      for (const id of fresh) asked.current.add(`${databaseId}\u0000${id}`);
      void adapter.titles(databaseId, fresh).then((found) => {
        for (const [id, title] of Object.entries(found))
          known.current.set(`${databaseId}\u0000${id}`, title);
        setVersion((v) => v + 1);
      });
    },
    [adapter],
  );
  const remember = useCallback(
    (databaseId: string, titles: Readonly<Record<string, string>>): void => {
      let changed = false;
      for (const [id, title] of Object.entries(titles)) {
        const key = `${databaseId}\u0000${id}`;
        asked.current.add(key);
        if (known.current.get(key) !== title) {
          known.current.set(key, title);
          changed = true;
        }
      }
      if (changed) setVersion((v) => v + 1);
    },
    [],
  );
  const titleOf = useCallback(
    (databaseId: string, rowId: string): string | null =>
      known.current.get(`${databaseId}\u0000${rowId}`) ?? null,
    [],
  );
  return useMemo(
    () => ({ titleOf, request, remember, version }),
    [titleOf, request, remember, version],
  );
}

/** Whether the main pointer is a finger (rows and handles grow to a touch target). Follows the device while mounted. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = coarseQuery();
      query?.addEventListener("change", notify);
      return () => query?.removeEventListener("change", notify);
    },
    () => coarseQuery()?.matches ?? false,
    () => false,
  );
}

const coarseQuery = (): MediaQueryList | null =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(pointer: coarse)")
    : null;
