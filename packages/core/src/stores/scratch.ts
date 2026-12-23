import type { JSONValue } from "../internal/json.ts";
import { memoryKeyValue } from "./memory.ts";
import type { KeyValueStore, StorePurpose } from "./types.ts";

/** One-time (scratch) store: values are consumed on read; nothing persists beyond the instance. */
export interface ScratchStore {
  put(key: string, value: JSONValue): void;
  /** Read and delete. */
  take<T extends JSONValue>(key: string): T | null;
  peek<T extends JSONValue>(key: string): T | null;
  clear(): void;
  readonly size: number;
}

/** Create a scratch store (privacy/"incognito", one-shot hand-offs). */
export function createScratchStore(): ScratchStore {
  const map = new Map<string, JSONValue>();
  return {
    put: (key, value) => void map.set(key, JSON.parse(JSON.stringify(value)) as JSONValue), // as-ok: JSON-safe
    take<T extends JSONValue>(key: string): T | null {
      const v = map.get(key) ?? null;
      map.delete(key);
      return v as T | null; // as-ok: caller-declared type
    },
    peek: <T extends JSONValue>(key: string): T | null => (map.get(key) ?? null) as T | null, // as-ok: caller-declared type
    clear: () => map.clear(),
    get size() {
      return map.size;
    },
  };
}

/** Per-purpose stores of an editor (`docs/internals/stores.md §3`). `ephemeral` forces memory everywhere. */
export interface StoreRegistry {
  get(purpose: StorePurpose): KeyValueStore;
  /** Replace/disable a purpose at runtime (`false` ⇒ memory only). */
  set(purpose: StorePurpose, store: KeyValueStore | false): void;
  /** Clear every store (logout). */
  clear(prefix?: string): Promise<void>;
  readonly ephemeral: boolean;
}

/** Create the registry; unspecified purposes fall back to memory so the editor always works. */
export function createStoreRegistry(
  config: Partial<Record<StorePurpose, KeyValueStore | false>> = {},
  ephemeral = false,
): StoreRegistry {
  const purposes: StorePurpose[] = ["prefs", "drafts", "journal", "outbox", "cache"];
  const stores = new Map<StorePurpose, KeyValueStore>();
  const assign = (p: StorePurpose, s: KeyValueStore | false | undefined): void => {
    stores.set(p, ephemeral || s === false || s === undefined ? memoryKeyValue() : s);
  };
  for (const p of purposes) assign(p, config[p]);
  return {
    ephemeral,
    get: (p) => stores.get(p) ?? memoryKeyValue(),
    set: (p, s) => assign(p, s),
    async clear(prefix) {
      for (const s of stores.values()) await s.clear?.(prefix);
    },
  };
}
