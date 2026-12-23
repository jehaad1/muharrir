import type { JSONObject } from "@muharrir/core";

/** Quiet time before a child snapshot becomes a parent undo step (`history: "proxy"`). */
export const PROXY_DELAY_MS = 400;
/** Larger child documents stay isolated: every undo step would hold a whole snapshot of them. */
export const PROXY_MAX_CHARS = 200_000;

/** Debounced committer of child snapshots into the parent's history. */
export interface ProxyCommitter {
  /** Remember the latest child document; it is committed after {@link PROXY_DELAY_MS} of quiet. */
  readonly push: (doc: JSONObject) => void;
  /** Commit what is pending now (blur, `Esc`, unmount). */
  readonly flush: () => void;
}

/**
 * Coalesces child changes into one undoable parent transaction per pause (EC-NST-30). `commit(doc, undoable)` is told
 * whether the snapshot may be a history step: documents above `maxChars` are written without one (documented cost).
 *
 * @example
 * const proxy = createProxyCommitter((doc, undoable) => host.setDoc(doc, { undoable }));
 * proxy.push(child.getJSON());
 * @since 1.0.0
 */
export function createProxyCommitter(
  commit: (doc: JSONObject, undoable: boolean) => void,
  delay: number = PROXY_DELAY_MS,
  maxChars: number = PROXY_MAX_CHARS,
): ProxyCommitter {
  let pending: JSONObject | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const doc = pending;
    pending = null;
    if (doc === null) return;
    // Measured once per pause, never per keystroke.
    commit(doc, JSON.stringify(doc).length <= maxChars);
  };
  return {
    push(doc) {
      pending = doc;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush,
  };
}
