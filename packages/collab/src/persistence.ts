import type { KeyValueStore } from "@muharrir/core";
import * as Y from "yjs";

/** What {@link yjsStorePersistence} returns for a document. */
export interface YjsPersistence {
  /** Resolves once the stored state was applied (seed/sync only after this, or a reload duplicates the seed). */
  readonly whenLoaded: Promise<void>;
  /** Resolves when every pending update reached the store. */
  flush(): Promise<void>;
  destroy(): void;
}

/** Options of {@link yjsStorePersistence}. */
export interface YjsStorePersistenceOptions {
  /** Merge the update log into one base snapshot after this many updates (default 50). */
  readonly compactAfter?: number;
  /** Storage or corrupt-entry problems (never thrown into the editor). */
  readonly onError?: (error: unknown) => void;
}

const ORIGIN = "muharrir:persistence";
const PAD = 10;

const toBase64 = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/**
 * Offline persistence for a Yjs document in any {@link KeyValueStore} (IndexedDB, web storage, memory) — the
 * y-indexeddb idea without the dependency: every update is appended to a log, the log is compacted into a base snapshot
 * every `compactAfter` updates, a reload applies base + log. Updates that came *from* the store are never written back.
 * Pass it as `yjsSync({ persistence })`; the adapter waits for `whenLoaded` before seeding a new document.
 *
 * @example
 * yjsSync({ doc, provider, persistence: yjsStorePersistence(indexedDbKeyValue({ name: "muharrir" }), `doc:${id}`) });
 * @since 1.0.0
 */
export function yjsStorePersistence(
  store: KeyValueStore,
  key: string,
  options: YjsStorePersistenceOptions = {},
): (doc: Y.Doc) => YjsPersistence {
  const compactAfter = Math.max(2, options.compactAfter ?? 50);
  const report = (error: unknown): void => options.onError?.(error);
  return (doc) => {
    const prefix = `${key}:u:`;
    const baseKey = `${key}:base`;
    let seq = 0;
    let logged = 0;
    let destroyed = false;
    let chain: Promise<void> = Promise.resolve();
    const enqueue = (fn: () => Promise<void>): Promise<void> => {
      chain = chain.then(fn).catch(report);
      return chain;
    };

    const load = async (): Promise<void> => {
      try {
        const base = await store.get<string>(baseKey);
        if (typeof base === "string") Y.applyUpdate(doc, fromBase64(base), ORIGIN);
        for (const name of (await store.list?.(prefix)) ?? []) {
          const n = Number(name.slice(prefix.length));
          if (Number.isInteger(n)) seq = Math.max(seq, n);
          try {
            const raw = await store.get<string>(name);
            if (typeof raw === "string") Y.applyUpdate(doc, fromBase64(raw), ORIGIN);
            logged++;
          } catch (error) {
            report(error); // one corrupt entry never loses the others
          }
        }
      } catch (error) {
        report(error);
      }
    };
    const whenLoaded = load();

    const compact = async (upTo: number): Promise<void> => {
      await store.set(baseKey, toBase64(Y.encodeStateAsUpdate(doc)));
      for (const name of (await store.list?.(prefix)) ?? []) {
        const n = Number(name.slice(prefix.length));
        if (Number.isInteger(n) && n <= upTo) await store.delete(name);
      }
      logged = 0;
    };

    const onUpdate = (update: Uint8Array, origin: unknown): void => {
      if (origin === ORIGIN || destroyed) return;
      void enqueue(async () => {
        await whenLoaded; // sequence numbers continue after the stored ones
        const n = ++seq;
        await store.set(`${prefix}${String(n).padStart(PAD, "0")}`, toBase64(update));
        if (++logged >= compactAfter) await compact(n);
      });
    };
    doc.on("update", onUpdate);

    return {
      whenLoaded,
      flush: () => enqueue(async () => undefined),
      destroy() {
        destroyed = true;
        doc.off("update", onUpdate);
      },
    };
  };
}
