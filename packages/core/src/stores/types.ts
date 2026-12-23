import type { Unsubscribe } from "../events/emitter.ts";
import type { MuharrirError } from "../internal/errors.ts";
import type { JSONObject, JSONValue } from "../internal/json.ts";

/** Async key-value storage (prefs, drafts, journal, outbox, cache). Values are JSON-safe. */
export interface KeyValueStore {
  get<T extends JSONValue>(key: string): Promise<T | null>;
  set<T extends JSONValue>(key: string, value: T, options?: { ttlMs?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list?(prefix: string): Promise<readonly string[]>;
  clear?(prefix?: string): Promise<void>;
  /** Cross-tab / reactive updates. */
  subscribe?(key: string, cb: (value: JSONValue | null) => void): Unsubscribe;
}

/** A loaded document snapshot. */
export interface LoadedDoc {
  readonly json: JSONObject;
  readonly version: string;
  readonly savedAt: number;
  readonly meta?: JSONValue;
}

/** Outcome of `DocumentStore.save` (compare-and-set + idempotency). */
export type SaveResult =
  | { readonly ok: true; readonly version: string; readonly hash: string }
  | { readonly ok: false; readonly conflict: LoadedDoc }
  | { readonly ok: false; readonly error: MuharrirError };

/** Document metadata for listings. */
export interface DocMeta {
  readonly id: string;
  readonly version: string;
  readonly savedAt: number;
}

/** Version history entry. */
export interface VersionMeta {
  readonly version: string;
  readonly savedAt: number;
}

/** Snapshot-level persistence (Convex, REST, IndexedDB, memory). Use a SyncAdapter for live co-editing. */
export interface DocumentStore {
  load(id: string, ctx?: { signal?: AbortSignal }): Promise<LoadedDoc | null>;
  save(
    id: string,
    json: JSONObject,
    options: { baseVersion: string | null; saveId: string; signal?: AbortSignal },
  ): Promise<SaveResult>;
  subscribe?(id: string, cb: (doc: LoadedDoc) => void): Unsubscribe;
  list?(query: {
    prefix?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ items: readonly DocMeta[]; next?: string }>;
  delete?(id: string): Promise<void>;
  versions?: {
    list(id: string): Promise<readonly VersionMeta[]>;
    get(id: string, version: string): Promise<LoadedDoc | null>;
  };
}

/** Purposes of the editor's internal stores (`docs/internals/stores.md §3`). */
export type StorePurpose = "prefs" | "drafts" | "journal" | "outbox" | "cache";
