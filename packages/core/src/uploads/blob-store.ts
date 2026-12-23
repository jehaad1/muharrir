import { MuharrirError } from "../internal/errors.ts";
import type { UploadMeta } from "./types.ts";

/** A file kept for an upload that has not finished, with what the manager needs to resume it. */
export interface PersistedBlob {
  readonly blob: Blob;
  readonly meta: UploadMeta;
  /** Epoch ms of the enqueue. */
  readonly savedAt: number;
}

/**
 * Durable storage for the bytes of unfinished uploads (EC-STO-12), so a reload or crash does not lose a picture that
 * was still uploading: the editor re-queues it on the next start. Values are `Blob`s, which only structured-clone
 * stores (IndexedDB, memory) can hold — not the JSON key-value stores.
 */
export interface BlobStore {
  put(id: string, entry: PersistedBlob): Promise<void>;
  get(id: string): Promise<PersistedBlob | null>;
  delete(id: string): Promise<void>;
  list(): Promise<readonly string[]>;
}

/**
 * In-memory blob store (tests, previews, `ephemeral` editors): nothing survives a reload.
 * @example
 * const store = memoryBlobStore();
 * @since 1.0.0
 */
export function memoryBlobStore(): BlobStore {
  const rows = new Map<string, PersistedBlob>();
  return {
    async put(id, entry) {
      rows.set(id, entry);
    },
    async get(id) {
      return rows.get(id) ?? null;
    },
    async delete(id) {
      rows.delete(id);
    },
    async list() {
      return [...rows.keys()];
    },
  };
}

/** Options of {@link indexedDbBlobStore}. */
export interface IndexedDbBlobOptions {
  /** Database name, e.g. `muharrir-uploads:${userId}` (one per user keeps shared devices apart, EC-STO-09). */
  readonly name: string;
  /** The factory to use (default: ambient `indexedDB`). Pass `fake-indexeddb` in tests. */
  readonly factory?: IDBFactory;
}

const STORE = "blobs";

function wrap<T>(req: IDBRequest<T>): Promise<T> {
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

function settled(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () =>
      reject(
        new MuharrirError(
          "E_STORE",
          `IndexedDB transaction failed: ${tx.error?.message ?? "quota?"}`,
        ),
      );
  });
}

/**
 * Blob store on IndexedDB. A `put` that hits the browser's storage quota rejects with `E_STORE` and the upload simply
 * continues without a durable copy.
 *
 * @example
 * const uploads = { persist: { store: indexedDbBlobStore({ name: `muharrir-uploads:${user.id}` }) } };
 * @since 1.0.0
 */
export function indexedDbBlobStore(options: IndexedDbBlobOptions): BlobStore {
  const factory = options.factory ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB; // as-ok: optional host global
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!factory)
      return Promise.reject(
        new MuharrirError("E_STORE", "IndexedDB is not available in this environment."),
      );
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(options.name, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        opened = null;
        reject(new MuharrirError("E_STORE", `Cannot open IndexedDB "${options.name}".`));
      };
    });
    return opened;
  };
  const tx = async (
    mode: IDBTransactionMode,
  ): Promise<{ s: IDBObjectStore; t: IDBTransaction }> => {
    const t = (await open()).transaction(STORE, mode);
    return { s: t.objectStore(STORE), t };
  };
  return {
    async put(id, entry) {
      const { s, t } = await tx("readwrite");
      s.put(entry, id);
      await settled(t);
    },
    async get(id) {
      const { s } = await tx("readonly");
      return ((await wrap(s.get(id))) as PersistedBlob | undefined) ?? null; // as-ok: written by put()
    },
    async delete(id) {
      const { s, t } = await tx("readwrite");
      s.delete(id);
      await settled(t);
    },
    async list() {
      const { s } = await tx("readonly");
      return (await wrap(s.getAllKeys())).map(String);
    },
  };
}
