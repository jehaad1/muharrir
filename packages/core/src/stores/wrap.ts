import { MuharrirError } from "../internal/errors.ts";
import type { JSONValue } from "../internal/json.ts";
import { hashJSON } from "./hash.ts";
import type { DocumentStore, KeyValueStore, LoadedDoc } from "./types.ts";

/**
 * Prefix every key (per app / user / doc namespacing; logout clears a namespace).
 * @example
 * ```tsx
 * import { memoryKeyValue, namespaced } from "@muharrir/core";
 *
 * const mine = namespaced(memoryKeyValue(), "user-1:");
 * ```
 */
export function namespaced(inner: KeyValueStore, prefix: string): KeyValueStore {
  const k = (key: string): string => `${prefix}${key}`;
  return {
    get: (key) => inner.get(k(key)),
    set: (key, value, o) => inner.set(k(key), value, o),
    delete: (key) => inner.delete(k(key)),
    async list(p) {
      return ((await inner.list?.(k(p))) ?? []).map((x) => x.slice(prefix.length));
    },
    clear: (p = "") => inner.clear?.(k(p)) ?? Promise.resolve(),
    ...(inner.subscribe
      ? {
          subscribe: (key: string, cb: (v: JSONValue | null) => void) =>
            inner.subscribe?.(k(key), cb) ?? (() => undefined),
        }
      : {}),
  };
}

/** Supplies the AES-GCM key for {@link encrypted}. */
export type KeyProvider = () => Promise<CryptoKey>;

const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/**
 * Encrypt values at rest with WebCrypto AES-GCM (shared-device mode). Keys stay in the clear for listing.
 * @example
 * ```tsx
 * import { encrypted, indexedDbKeyValue } from "@muharrir/core";
 *
 * const store = encrypted(indexedDbKeyValue({ name: "drafts" }), async () => key);
 * ```
 */
export function encrypted(
  inner: KeyValueStore,
  keyProvider: KeyProvider,
  subtle?: SubtleCrypto,
): KeyValueStore {
  const crypto =
    subtle ?? (globalThis as unknown as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle; // as-ok: capability probe
  if (!crypto)
    throw new MuharrirError("E_UNSUPPORTED", "WebCrypto is not available; cannot encrypt storage.");
  const getRandom = (n: number): Uint8Array =>
    (
      globalThis as unknown as { crypto: { getRandomValues(a: Uint8Array): Uint8Array } }
    ).crypto.getRandomValues(new Uint8Array(n)); // as-ok: capability probe
  return {
    async get<T extends JSONValue>(key: string): Promise<T | null> {
      const blob = await inner.get<string>(key);
      if (blob === null) return null;
      const [ivB64, dataB64] = blob.split(".");
      if (!ivB64 || !dataB64) return null;
      try {
        const plain = await crypto.decrypt(
          { name: "AES-GCM", iv: unb64(ivB64) as BufferSource },
          await keyProvider(),
          unb64(dataB64) as BufferSource,
        );
        return JSON.parse(new TextDecoder().decode(plain)) as T; // as-ok: written by set()
      } catch {
        return null; // wrong key / tampered: treat as absent, never throw plaintext errors
      }
    },
    async set(key, value, o) {
      const iv = getRandom(12);
      const data = await crypto.encrypt(
        { name: "AES-GCM", iv: iv as BufferSource },
        await keyProvider(),
        new TextEncoder().encode(JSON.stringify(value)),
      );
      await inner.set(key, `${b64(iv)}.${b64(new Uint8Array(data))}`, o);
    },
    delete: (key) => inner.delete(key),
    ...(inner.list ? { list: (p: string) => inner.list?.(p) ?? Promise.resolve([]) } : {}),
    ...(inner.clear ? { clear: (p?: string) => inner.clear?.(p) ?? Promise.resolve() } : {}),
  };
}

/**
 * Read-through cache + write-behind: `read` stores are tried in order, `write` is authoritative.
 * @example
 * ```tsx
 * import { composeDocumentStores, memoryDocumentStore } from "@muharrir/core";
 *
 * const cache = memoryDocumentStore();
 * const remote = memoryDocumentStore();
 * const store = composeDocumentStores({ read: [cache, remote], write: remote, cache });
 * ```
 */
export function composeDocumentStores(config: {
  read: readonly DocumentStore[];
  write: DocumentStore;
  cache?: DocumentStore;
}): DocumentStore {
  return {
    async load(id, ctx) {
      for (const store of [...(config.cache ? [config.cache] : []), ...config.read]) {
        const doc = await store.load(id, ctx);
        if (doc) return doc;
      }
      return null;
    },
    async save(id, json, o) {
      const result = await config.write.save(id, json, o);
      if (result.ok && config.cache) {
        // Best-effort cache fill: the cache never decides correctness.
        const cached = await config.cache.load(id);
        await config.cache
          .save(id, json, { baseVersion: cached?.version ?? null, saveId: o.saveId })
          .catch(() => undefined);
      }
      return result;
    },
    ...(config.write.subscribe
      ? {
          subscribe: (id: string, cb: (doc: LoadedDoc) => void) =>
            config.write.subscribe?.(id, cb) ?? (() => undefined),
        }
      : {}),
  };
}

/** Dual-write migration helper: writes go to both; `diverged` reports hash mismatches. */
export function mirrorStores(
  primary: DocumentStore,
  secondary: DocumentStore,
  onDivergence?: (id: string, a: string, b: string) => void,
): DocumentStore {
  return {
    load: (id, ctx) => primary.load(id, ctx),
    async save(id, json, o) {
      const result = await primary.save(id, json, o);
      if (result.ok) {
        const existing = await secondary.load(id);
        const second = await secondary.save(id, json, {
          baseVersion: existing?.version ?? null,
          saveId: o.saveId,
        });
        if (second.ok && second.hash !== result.hash) onDivergence?.(id, result.hash, second.hash);
        if (!second.ok) onDivergence?.(id, result.hash, hashJSON("secondary-failed"));
      }
      return result;
    },
  };
}
