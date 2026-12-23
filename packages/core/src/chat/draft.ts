import type { JSONObject, JSONValue } from "../internal/json.ts";
import type { KeyValueStore } from "../stores/types.ts";

/** Persists the composer content per conversation key (`drafts` store, EC-CHT-05). */
export interface DraftSync {
  /** Schedule a debounced write of `read()` (an empty composer deletes the draft). */
  touch(): void;
  /** Write now (conversation switch, unmount). */
  flush(): Promise<void>;
  /** Delete the draft (after a successful send). */
  clear(): Promise<void>;
  /** The stored content, or `null`. */
  restore(): Promise<JSONObject | null>;
  /** Switch conversation: the current draft is flushed to the old key first. */
  setKey(key: string): Promise<void>;
  readonly failed: boolean;
  dispose(): void;
}

/** What {@link createDraftSync} reads from the composer. */
export interface DraftSource {
  /** Current content, or `null` when there is nothing worth keeping. */
  read(): JSONObject | null;
  /** Called when `failed` flips. */
  onFailure(failed: boolean): void;
}

const VERSION = 1;

/** Create the draft synchronizer. Store errors never throw into the editor: the content stays where it is. */
export function createDraftSync(
  store: KeyValueStore,
  initialKey: string,
  source: DraftSource,
  debounceMs = 500,
): DraftSync {
  let key = initialKey;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failed = false;
  const mark = (value: boolean): void => {
    if (failed === value) return;
    failed = value;
    source.onFailure(value);
  };
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const write = async (): Promise<void> => {
    cancel();
    const json = source.read();
    try {
      if (json === null) await store.delete(key);
      else await store.set(key, { v: VERSION, json } as unknown as JSONValue); // as-ok: JSON-safe by construction
      mark(false);
    } catch {
      mark(true);
    }
  };
  return {
    touch() {
      cancel();
      timer = setTimeout(() => void write(), debounceMs);
    },
    flush: write,
    async clear() {
      cancel();
      try {
        await store.delete(key);
        mark(false);
      } catch {
        mark(true);
      }
    },
    async restore() {
      try {
        const stored = await store.get<{ v: number; json: JSONObject }>(key);
        // A draft written by an unknown future version is ignored, never mangled.
        return stored && stored.v === VERSION && stored.json ? stored.json : null;
      } catch {
        mark(true);
        return null;
      }
    },
    async setKey(next) {
      if (next === key) return;
      await write();
      key = next;
    },
    get failed() {
      return failed;
    },
    dispose: cancel,
  };
}
