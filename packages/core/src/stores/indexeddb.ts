import { type Clock, systemClock } from "../internal/env.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONValue } from "../internal/json.ts";
import type { KeyValueStore } from "./types.ts";

interface Row {
  readonly v: JSONValue;
  readonly exp: number | null;
}

/** Options for {@link indexedDbKeyValue}. */
export interface IndexedDbOptions {
  readonly name: string;
  readonly storeName?: string;
  /** The factory to use (default: ambient `indexedDB`). Pass `fake-indexeddb` in tests. */
  readonly factory?: IDBFactory;
  /** Key-range constructor (default: ambient `IDBKeyRange`). */
  readonly keyRange?: typeof IDBKeyRange;
  readonly clock?: Clock;
  /** Cross-tab change notifications. Default: ambient `BroadcastChannel` when present. */
  readonly channel?: BroadcastChannel | null;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(
        new MuharrirError(
          "E_STORE",
          `IndexedDB request failed: ${req.error?.message ?? "unknown"}`,
        ),
      );
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(
        new MuharrirError(
          "E_STORE",
          `IndexedDB transaction failed: ${tx.error?.message ?? "unknown"}`,
        ),
      );
    tx.onabort = () =>
      reject(
        new MuharrirError(
          "E_STORE",
          `IndexedDB transaction aborted: ${tx.error?.message ?? "quota?"}`,
        ),
      );
  });
}

/**
 * Durable key-value store on IndexedDB (drafts, journal, outbox). TTL, prefix listing, cross-tab subscribe.
 * @example
 * ```tsx
 * import { createEditor, indexedDbKeyValue } from "@muharrir/core";
 *
 * const store = indexedDbKeyValue({ name: "drafts" });
 * createEditor({ preset: "blocks", journal: { store, docId: "note-1" } });
 * ```
 */
export function indexedDbKeyValue(options: IndexedDbOptions): KeyValueStore {
  const clock = options.clock ?? systemClock;
  const storeName = options.storeName ?? "kv";
  const keyRange = (): typeof IDBKeyRange => {
    const kr =
      options.keyRange ??
      (globalThis as unknown as { IDBKeyRange?: typeof IDBKeyRange }).IDBKeyRange; // as-ok: capability probe
    if (!kr)
      throw new MuharrirError("E_STORE", "IDBKeyRange is not available in this environment.");
    return kr;
  };
  const factory =
    options.factory ?? (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB; // as-ok: capability probe
  const channel =
    options.channel !== undefined
      ? options.channel
      : typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(`muharrir:idb:${options.name}`);
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!factory)
      return Promise.reject(
        new MuharrirError("E_STORE", "IndexedDB is not available in this environment."),
      );
    dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(options.name, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(storeName))
          req.result.createObjectStore(storeName);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(
          new MuharrirError(
            "E_STORE",
            `Cannot open IndexedDB "${options.name}": ${req.error?.message ?? "unknown"}`,
          ),
        );
      };
    });
    return dbPromise;
  };
  const store = async (
    mode: IDBTransactionMode,
  ): Promise<{ s: IDBObjectStore; tx: IDBTransaction }> => {
    const db = await open();
    const tx = db.transaction(storeName, mode);
    return { s: tx.objectStore(storeName), tx };
  };
  const listeners = new Map<string, Set<(v: JSONValue | null) => void>>();
  const emitLocal = (key: string, value: JSONValue | null): void => {
    for (const cb of listeners.get(key) ?? []) cb(value);
  };
  if (channel) {
    channel.onmessage = (e: MessageEvent) => {
      const msg = e.data as { key?: string; value?: JSONValue | null } | null;
      if (msg?.key !== undefined) emitLocal(msg.key, msg.value ?? null);
    };
  }
  const announce = (key: string, value: JSONValue | null): void => {
    emitLocal(key, value);
    channel?.postMessage({ key, value });
  };
  return {
    async get<T extends JSONValue>(key: string): Promise<T | null> {
      const { s } = await store("readonly");
      const row = (await request(s.get(key))) as Row | undefined;
      if (!row) return null;
      if (row.exp !== null && row.exp <= clock.now()) {
        await this.delete(key);
        return null;
      }
      return row.v as T; // as-ok: caller-declared type
    },
    async set(key, value, o) {
      const { s, tx } = await store("readwrite");
      s.put({ v: value, exp: o?.ttlMs ? clock.now() + o.ttlMs : null } satisfies Row, key);
      await done(tx);
      announce(key, value);
    },
    async delete(key) {
      const { s, tx } = await store("readwrite");
      s.delete(key);
      await done(tx);
      announce(key, null);
    },
    async list(prefix) {
      const { s } = await store("readonly");
      const keys = (await request(
        s.getAllKeys(keyRange().bound(prefix, `${prefix}\uffff`)),
      )) as IDBValidKey[];
      return keys.map(String).sort();
    },
    async clear(prefix = "") {
      const { s, tx } = await store("readwrite");
      if (prefix === "") s.clear();
      else s.delete(keyRange().bound(prefix, `${prefix}\uffff`));
      await done(tx);
    },
    subscribe(key, cb) {
      let set = listeners.get(key);
      if (!set) {
        set = new Set();
        listeners.set(key, set);
      }
      set.add(cb);
      return () => set.delete(cb);
    },
  };
}
