import { type Clock, systemClock } from "../internal/env.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONValue } from "../internal/json.ts";
import { memoryKeyValue } from "./memory.ts";
import type { KeyValueStore } from "./types.ts";

/** The subset of the Web Storage API used (`localStorage`, `sessionStorage`, MMKV adapters…). */
export interface StorageLike {
  readonly length: number;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
}

interface Envelope {
  readonly v: JSONValue;
  readonly exp: number | null;
}

/**
 * Key-value store over Web Storage. Storage can be evicted, blocked or full (Safari ITP, private windows,
 * quotas), so failures degrade to an in-memory store and `unsafe` reports it (never silently lose writes).
 * @example
 * ```tsx
 * import { webStorageKeyValue } from "@muharrir/core";
 *
 * const store = webStorageKeyValue(window.localStorage, { prefix: "app:" });
 * ```
 */
export function webStorageKeyValue(
  storage: StorageLike,
  options: { prefix?: string; clock?: Clock; onUnsafe?: (error: unknown) => void } = {},
): KeyValueStore & { readonly unsafe: boolean } {
  const prefix = options.prefix ?? "muharrir:";
  const clock = options.clock ?? systemClock;
  const fallback = memoryKeyValue(clock);
  let unsafe = false;
  const degrade = (error: unknown): void => {
    unsafe = true;
    options.onUnsafe?.(error);
  };
  const keyOf = (k: string): string => `${prefix}${k}`;
  return {
    get unsafe() {
      return unsafe;
    },
    async get<T extends JSONValue>(key: string): Promise<T | null> {
      try {
        const raw = storage.getItem(keyOf(key));
        if (raw === null) return fallback.get<T>(key);
        const env = JSON.parse(raw) as Envelope; // as-ok: written by set()
        if (env.exp !== null && env.exp <= clock.now()) {
          storage.removeItem(keyOf(key));
          return null;
        }
        return env.v as T; // as-ok: caller-declared type
      } catch (error) {
        degrade(error);
        return fallback.get<T>(key);
      }
    },
    async set(key, value, o) {
      const env: Envelope = { v: value, exp: o?.ttlMs ? clock.now() + o.ttlMs : null };
      try {
        storage.setItem(keyOf(key), JSON.stringify(env));
      } catch (error) {
        degrade(error);
        await fallback.set(key, value, o);
      }
    },
    async delete(key) {
      try {
        storage.removeItem(keyOf(key));
      } catch (error) {
        degrade(error);
      }
      await fallback.delete(key);
    },
    async list(prefixFilter) {
      const out = new Set<string>();
      try {
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k?.startsWith(prefix) && k.slice(prefix.length).startsWith(prefixFilter))
            out.add(k.slice(prefix.length));
        }
      } catch (error) {
        degrade(error);
      }
      for (const k of (await fallback.list?.(prefixFilter)) ?? []) out.add(k);
      return [...out].sort();
    },
    async clear(prefixFilter = "") {
      const keys = await this.list?.(prefixFilter);
      for (const k of keys ?? []) await this.delete(k);
    },
  };
}

/** Guard used by hosts that must never throw from storage access. */
export function assertStorage(storage: StorageLike | null | undefined): StorageLike {
  if (!storage) throw new MuharrirError("E_STORE", "No storage available in this environment.");
  return storage;
}
