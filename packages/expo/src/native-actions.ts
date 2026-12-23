import type { JSONValue, KeyValueStore, SignedUpload, Uploader, UploadMeta } from "@muharrir/core";
import type { DomMentionRef } from "./props.ts";

/**
 * The `Uploader` of a DOM editor: `sign` is the native action; the PUT runs in the webview (progress events).
 * @example
 * ```tsx
 * import { uploaderFromActions } from "@muharrir/expo";
 *
 * const uploader = uploaderFromActions(async (meta) => signUpload(meta));
 * ```
 */
export function uploaderFromActions(
  signUpload: (meta: UploadMeta) => Promise<SignedUpload>,
): Uploader {
  return { sign: (meta) => signUpload(meta) };
}

/** A mention directory over a native search action. A stale answer (the query moved on) resolves to nothing. */
export function mentionDirectoryFromAction(
  search: (query: string) => Promise<readonly DomMentionRef[]>,
): {
  search(query: string, ctx: { readonly signal: AbortSignal }): Promise<readonly DomMentionRef[]>;
} {
  return {
    async search(query, ctx) {
      const found = await search(query);
      return ctx.signal.aborted ? [] : found;
    },
  };
}

/** Native key-value actions (MMKV / AsyncStorage behind the bridge). */
export interface NativeKeyValueActions {
  get(key: string): Promise<JSONValue | null>;
  set(key: string, value: JSONValue): Promise<void>;
  delete(key: string): Promise<void>;
  list?(prefix: string): Promise<readonly string[]>;
}

/**
 * A `KeyValueStore` backed by native actions, for state that must outlive the webview (the OS may clear
 * `localStorage`): drafts, the write-ahead journal, recents. TTLs are enforced here on read.
 *
 * @example
 * const store = keyValueFromActions({ get: native.get, set: native.set, delete: native.del });
 * @since 1.0.0
 */
export function keyValueFromActions(
  actions: NativeKeyValueActions,
  now: () => number = Date.now,
): KeyValueStore {
  interface Envelope {
    readonly v: JSONValue;
    readonly exp?: number;
  }
  const isEnvelope = (value: JSONValue | null): value is Envelope & Record<string, JSONValue> =>
    typeof value === "object" && value !== null && !Array.isArray(value) && "v" in value;
  return {
    async get<T extends JSONValue>(key: string): Promise<T | null> {
      const raw = await actions.get(key);
      if (!isEnvelope(raw)) return null;
      if (typeof raw.exp === "number" && raw.exp <= now()) {
        await actions.delete(key);
        return null;
      }
      return raw.v as T; // as-ok: the caller names the type it stored
    },
    async set(key, value, options) {
      const envelope: Record<string, JSONValue> =
        options?.ttlMs === undefined ? { v: value } : { v: value, exp: now() + options.ttlMs };
      await actions.set(key, envelope);
    },
    delete: (key) => actions.delete(key),
    ...(actions.list
      ? { list: (prefix: string) => actions.list?.(prefix) ?? Promise.resolve([]) }
      : {}),
  };
}
