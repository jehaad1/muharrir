import type { Unsubscribe } from "../events/emitter.ts";
import { type Clock, systemClock } from "../internal/env.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject, JSONValue } from "../internal/json.ts";
import { hashJSON } from "./hash.ts";
import type {
  DocMeta,
  DocumentStore,
  KeyValueStore,
  LoadedDoc,
  SaveResult,
  VersionMeta,
} from "./types.ts";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T; // as-ok: JSON-safe value

/** In-memory key-value store with TTL (also the ephemeral/scratch backend). */
export function memoryKeyValue(clock: Clock = systemClock): KeyValueStore {
  const data = new Map<string, { value: string; exp: number | null }>();
  const subs = new Map<string, Set<(v: JSONValue | null) => void>>();
  const notify = (key: string, value: JSONValue | null): void => {
    for (const cb of subs.get(key) ?? []) cb(value);
  };
  const live = (key: string): JSONValue | null => {
    const e = data.get(key);
    if (!e) return null;
    if (e.exp !== null && e.exp <= clock.now()) {
      data.delete(key);
      return null;
    }
    return JSON.parse(e.value) as JSONValue; // as-ok: stored via JSON.stringify
  };
  return {
    get: async <T extends JSONValue>(key: string) => live(key) as T | null,
    async set(key, value, options) {
      data.set(key, {
        value: JSON.stringify(value),
        exp: options?.ttlMs ? clock.now() + options.ttlMs : null,
      });
      notify(key, clone(value));
    },
    async delete(key) {
      data.delete(key);
      notify(key, null);
    },
    async list(prefix) {
      return [...data.keys()].filter((k) => k.startsWith(prefix) && live(k) !== null).sort();
    },
    async clear(prefix = "") {
      for (const k of [...data.keys()]) {
        if (k.startsWith(prefix)) {
          data.delete(k);
          notify(k, null);
        }
      }
    },
    subscribe(key, cb) {
      let set = subs.get(key);
      if (!set) {
        set = new Set();
        subs.set(key, set);
      }
      set.add(cb);
      return () => set.delete(cb);
    },
  };
}

interface Row {
  json: JSONObject;
  version: number;
  savedAt: number;
  lastSaveId: string | null;
  lastHash: string;
  history: { version: number; savedAt: number; json: JSONObject }[];
}

/**
 * In-memory document store: CAS versions, idempotent saves, subscriptions, history. Reference implementation.
 * @example
 * ```tsx
 * import { memoryDocumentStore } from "@muharrir/core";
 *
 * const store = memoryDocumentStore();
 * ```
 */
export function memoryDocumentStore(
  options: { clock?: Clock; maxVersions?: number } = {},
): DocumentStore {
  const clock = options.clock ?? systemClock;
  const max = options.maxVersions ?? 20;
  const rows = new Map<string, Row>();
  const subs = new Map<string, Set<(doc: LoadedDoc) => void>>();
  const toLoaded = (row: Row): LoadedDoc => ({
    json: clone(row.json),
    version: `v${row.version}`,
    savedAt: row.savedAt,
  });
  const aborted = (signal?: AbortSignal): void => {
    if (signal?.aborted) throw new MuharrirError("E_ABORTED", "Operation aborted.");
  };
  return {
    async load(id, ctx) {
      aborted(ctx?.signal);
      const row = rows.get(id);
      return row ? toLoaded(row) : null;
    },
    async save(id, json, o): Promise<SaveResult> {
      aborted(o.signal);
      const row = rows.get(id);
      const hash = hashJSON(json);
      if (row && row.lastSaveId === o.saveId)
        return { ok: true, version: `v${row.version}`, hash: row.lastHash };
      const current = row ? `v${row.version}` : null;
      if (o.baseVersion !== current) {
        return row
          ? { ok: false, conflict: toLoaded(row) }
          : {
              ok: false,
              error: new MuharrirError(
                "E_CONFLICT",
                `Unknown base version for new document "${id}".`,
              ),
            };
      }
      const version = (row?.version ?? 0) + 1;
      const next: Row = {
        json: clone(json),
        version,
        savedAt: clock.now(),
        lastSaveId: o.saveId,
        lastHash: hash,
        history: [
          ...(row?.history ?? []),
          { version, savedAt: clock.now(), json: clone(json) },
        ].slice(-max),
      };
      rows.set(id, next);
      for (const cb of subs.get(id) ?? []) cb(toLoaded(next));
      return { ok: true, version: `v${version}`, hash };
    },
    subscribe(id, cb): Unsubscribe {
      let set = subs.get(id);
      if (!set) {
        set = new Set();
        subs.set(id, set);
      }
      set.add(cb);
      return () => set.delete(cb);
    },
    async list(query) {
      const items: DocMeta[] = [...rows.entries()]
        .filter(([id]) => id.startsWith(query.prefix ?? ""))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([id, r]) => ({ id, version: `v${r.version}`, savedAt: r.savedAt }));
      const start = query.cursor ? items.findIndex((i) => i.id > (query.cursor ?? "")) : 0;
      const page = start < 0 ? [] : items.slice(start, start + (query.limit ?? 50));
      const last = page[page.length - 1];
      const hasMore = start >= 0 && start + page.length < items.length;
      return { items: page, ...(hasMore && last ? { next: last.id } : {}) };
    },
    async delete(id) {
      rows.delete(id);
    },
    versions: {
      async list(id): Promise<readonly VersionMeta[]> {
        return (rows.get(id)?.history ?? []).map((h) => ({
          version: `v${h.version}`,
          savedAt: h.savedAt,
        }));
      },
      async get(id, version) {
        const h = rows.get(id)?.history.find((x) => `v${x.version}` === version);
        return h ? { json: clone(h.json), version, savedAt: h.savedAt } : null;
      },
    },
  };
}
