import {
  createDraftSync,
  type DraftSync,
  type JSONObject,
  type KeyValueStore,
  memoryKeyValue,
} from "@muharrir/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** Options of {@link useDraft}. */
export interface UseDraftOptions {
  /** Identity of the draft (`reply:${threadId}`); changing it flushes the old draft and loads the new one. */
  readonly key: string;
  /** Where drafts live (the host's `drafts` store); default: memory (lost on reload). */
  readonly store?: KeyValueStore;
  /** Quiet time before a write (default 500 ms). */
  readonly debounceMs?: number;
}

/** What {@link useDraft} returns. */
export interface DraftHandle {
  /** `loading` until the stored draft was read; `failed` when the store errors (the content stays where it is). */
  readonly status: "loading" | "ready" | "failed";
  /** The stored content for the current key (valid once `status` is not `loading`), or `null`. */
  readonly restored: JSONObject | null;
  /** Remember `json` (debounced); `null` deletes the draft. */
  save(json: JSONObject | null): void;
  /** Write now (the conversation switches, the dialog closes). */
  flush(): Promise<void>;
  /** Delete the draft (after a successful submit). */
  clear(): Promise<void>;
}

/**
 * A debounced, per-key draft (`docs/internals/stores.md`): restores what was typed before, writes after a quiet moment, flushes on
 * unmount and key change, never throws into the UI. Storage errors flip `status` to `failed` and nothing else.
 *
 * @example
 * const draft = useDraft({ key: `reply:${threadId}`, store: drafts });
 * // draft.restored → initial content; draft.save(editor.getJSON()) on change; await draft.clear() after sending.
 * @since 1.0.0
 */
export function useDraft({ key, store, debounceMs }: UseDraftOptions): DraftHandle {
  const fallback = useMemo(() => memoryKeyValue(), []);
  const kv = store ?? fallback;
  const pending = useRef<JSONObject | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; json: JSONObject | null } | null>(null);
  const keyRef = useRef(key);
  const sync = useRef<{ store: KeyValueStore; sync: DraftSync } | null>(null);
  const syncFor = useCallback(
    (target: KeyValueStore): DraftSync => {
      if (sync.current?.store !== target) {
        sync.current?.sync.dispose();
        sync.current = {
          store: target,
          sync: createDraftSync(
            target,
            keyRef.current,
            { read: () => pending.current, onFailure: setFailed },
            debounceMs,
          ),
        };
      }
      return sync.current.sync;
    },
    [debounceMs],
  );

  // Switching key writes the old draft under the OLD key first, then loads the new one.
  useEffect(() => {
    let live = true;
    const draft = syncFor(kv);
    void (async () => {
      if (keyRef.current !== key) {
        await draft.setKey(key);
        keyRef.current = key;
        pending.current = null;
      }
      const json = await draft.restore();
      if (live) setLoaded({ key, json });
    })();
    return () => {
      live = false;
    };
  }, [key, kv, syncFor]);

  // Leaving writes what is pending (the timer would be canceled with the component).
  useEffect(
    () => () => {
      const draft = sync.current?.sync;
      if (draft) void draft.flush().then(() => draft.dispose());
    },
    [],
  );

  return useMemo<DraftHandle>(
    () => ({
      status: failed ? "failed" : loaded?.key === key ? "ready" : "loading",
      restored: loaded?.key === key ? loaded.json : null,
      save(json) {
        pending.current = json;
        syncFor(kv).touch();
      },
      flush: () => syncFor(kv).flush(),
      async clear() {
        pending.current = null;
        await syncFor(kv).clear();
      },
    }),
    [failed, loaded, key, kv, syncFor],
  );
}
