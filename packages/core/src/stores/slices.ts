import type { Unsubscribe } from "../events/emitter.ts";
import type { JSONValue } from "../internal/json.ts";
import type { KeyValueStore } from "./types.ts";

/** A typed, optionally persisted piece of editor state (`editor.store`). */
export interface SliceDefinition<T extends JSONValue> {
  readonly key: string;
  readonly initial: T;
  /** Persist through a KeyValueStore (e.g. `prefs`). */
  readonly persist?: {
    readonly store: KeyValueStore;
    readonly ttlMs?: number;
    /**
     * Shape version of the persisted value. With a version the value is stored as `{ $v, value }`; a value stored by an
     * older shape (or a plain legacy value, version 0) goes through `migrate`, and without a usable migration the slice
     * resets to `initial`. Hydration never throws.
     */
    readonly version?: number;
    readonly migrate?: (stored: JSONValue, fromVersion: number) => T | null;
  };
}

/** Handle to one slice. */
export interface Slice<T extends JSONValue> {
  get(): T;
  set(value: T | ((prev: T) => T)): void;
  subscribe(cb: (value: T) => void): Unsubscribe;
  /** Load the persisted value (if any) into memory. */
  hydrate(): Promise<void>;
}

/** Registry of slices. Updates are synchronous in memory; persistence is write-behind. */
export interface SliceStore {
  slice<T extends JSONValue>(def: SliceDefinition<T>): Slice<T>;
  snapshot(): Readonly<Record<string, JSONValue>>;
}

/**
 * The value of a persisted slice for the current shape: the stored one, a migrated one, or `initial` when a versioned
 * value cannot be migrated (`undefined` = keep what is in memory).
 */
function revive<T extends JSONValue>(
  stored: JSONValue,
  persist: NonNullable<SliceDefinition<T>["persist"]>,
): JSONValue | undefined {
  if (persist.version === undefined) return stored;
  const env: Readonly<Record<string, JSONValue>> | null =
    stored && typeof stored === "object" && !Array.isArray(stored)
      ? (stored as Readonly<Record<string, JSONValue>>) // as-ok: checked: a non-array object
      : null;
  const tagged = env?.["$v"];
  const from = typeof tagged === "number" ? tagged : 0; // plain legacy values are version 0
  const raw = env && tagged !== undefined ? (env["value"] ?? null) : stored;
  if (from === persist.version) return raw;
  try {
    return persist.migrate?.(raw, from) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Create the slice store. */
export function createSliceStore(): SliceStore {
  const slices = new Map<string, Slice<JSONValue>>();
  const values = new Map<string, JSONValue>();
  return {
    slice<T extends JSONValue>(def: SliceDefinition<T>): Slice<T> {
      const existing = slices.get(def.key);
      if (existing) return existing as unknown as Slice<T>; // as-ok: same key ⇒ same definition
      const subs = new Set<(v: T) => void>();
      values.set(def.key, def.initial);
      const api: Slice<T> = {
        get: () => values.get(def.key) as T, // as-ok: set above
        set(next) {
          const prev = values.get(def.key) as T; // as-ok: set above
          const value = typeof next === "function" ? (next as (p: T) => T)(prev) : next; // as-ok: JSON values are never functions
          if (Object.is(value, prev)) return;
          values.set(def.key, value);
          for (const cb of [...subs]) cb(value);
          if (def.persist)
            void def.persist.store
              .set(
                def.key,
                (def.persist.version === undefined
                  ? value
                  : { $v: def.persist.version, value }) as JSONValue, // as-ok: JSON-safe envelope
                def.persist.ttlMs ? { ttlMs: def.persist.ttlMs } : undefined,
              )
              .catch(() => undefined);
        },
        subscribe(cb) {
          subs.add(cb);
          return () => subs.delete(cb);
        },
        async hydrate() {
          const persist = def.persist;
          if (!persist) return;
          let stored: JSONValue | null = null;
          try {
            stored = await persist.store.get<JSONValue>(def.key);
          } catch {
            return; // a blocked/failing store keeps the in-memory value
          }
          if (stored === null) return;
          const value = revive(stored, persist);
          if (value === undefined) return;
          values.set(def.key, value);
          for (const cb of [...subs]) cb(value as T); // as-ok: revived by this definition
        },
      };
      slices.set(def.key, api as unknown as Slice<JSONValue>); // as-ok: heterogeneous registry
      return api;
    },
    snapshot: () => Object.fromEntries(values),
  };
}
