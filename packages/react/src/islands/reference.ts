import type { JSONObject, NestedDocumentStore } from "@muharrir/core";
import { useCallback, useEffect, useRef, useState } from "react";

/** Where a reference block's document is: not requested yet, on its way, usable, absent, or failed to load. */
export interface ReferenceState {
  readonly status: "idle" | "loading" | "ready" | "missing" | "error";
  readonly doc: JSONObject | null;
  readonly title: string | null;
  /** Bumps when the document was replaced from outside (another editor, a remote change): the child must reload. */
  readonly revision: number;
}

/** What {@link useReferenceDocument} hands the island. */
export interface Reference {
  readonly state: ReferenceState;
  /** The last save failed (the child keeps the text; the next change or `retry` saves again). */
  readonly saveFailed: boolean;
  /** Queue the child's document; written after a short pause, or at once by `flush`. */
  save(doc: JSONObject, title: string | null): void;
  /** Write whatever is queued now (blur, `Esc`, unmount). */
  flush(): Promise<void>;
}

const SAVE_DELAY_MS = 300;
const IDLE: ReferenceState = { status: "idle", doc: null, title: null, revision: 0 };
const sameJSON = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The first line of text of a document, as the cached title of a reference block (never more than 80 characters). */
export function titleOf(doc: unknown): string | null {
  const walk = (node: unknown, depth: number): string | null => {
    if (depth > 32 || !node || typeof node !== "object") return null;
    const n = node as { text?: unknown; content?: unknown };
    if (typeof n.text === "string" && n.text.trim() !== "") return n.text.trim().slice(0, 80);
    if (Array.isArray(n.content)) {
      for (const c of n.content) {
        const found = walk(c, depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(doc, 0);
}

/**
 * Load, watch and save the document behind a reference block. Loads only while `enabled` (the island is mounted), reloads
 * the child when someone else changes the document (never for the echo of its own save), and writes with a debounce, a
 * flush on demand and a flush when the island unmounts. Failures never throw: `status` and `saveFailed` carry them.
 */
export function useReferenceDocument(
  store: NestedDocumentStore | undefined,
  docId: string | null,
  enabled: boolean,
  onMissing: "placeholder" | "empty",
): Reference {
  const [state, setState] = useState<ReferenceState>(IDLE);
  const [saveFailed, setSaveFailed] = useState(false);
  const pending = useRef<{ doc: JSONObject; title: string | null } | null>(null);
  const lastSaved = useRef<JSONObject | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    if (!next || !store || !docId) return;
    pending.current = null;
    lastSaved.current = next.doc;
    const result = await store.save(docId, next);
    setSaveFailed(!result.ok);
    if (!result.ok && pending.current === null) pending.current = next; // retried by the next change or flush
  }, [store, docId]);

  const save = useCallback(
    (doc: JSONObject, title: string | null): void => {
      pending.current = { doc, title };
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    if (!enabled) return;
    if (!store || !docId) {
      setState({ ...IDLE, status: "missing" });
      return;
    }
    const abort = new AbortController();
    const absent: ReferenceState =
      onMissing === "empty"
        ? { status: "ready", doc: null, title: null, revision: 0 }
        : { ...IDLE, status: "missing" };
    setState({ ...IDLE, status: "loading" });
    void store.load(docId, { signal: abort.signal }).then((r) => {
      if (abort.signal.aborted) return;
      if (!r.ok) return setState({ ...IDLE, status: "error" });
      if (!r.value) return setState(absent);
      setState({ status: "ready", doc: r.value.doc, title: r.value.title ?? null, revision: 0 });
    });
    const off = store.subscribe?.(docId, (value) => {
      if (abort.signal.aborted) return;
      if (value === null) return setState(absent);
      // The echo of our own save (or a change while we still hold unsaved text) must not reload the child.
      if (pending.current || sameJSON(value.doc, lastSaved.current)) return;
      setState((s) => ({
        status: "ready",
        doc: value.doc,
        title: value.title ?? null,
        revision: s.revision + 1,
      }));
    });
    return () => {
      abort.abort();
      off?.();
    };
  }, [store, docId, enabled, onMissing]);

  // Unsaved text must survive the island unmounting (scrolled away, parent destroyed).
  useEffect(() => () => void flush(), [flush]);

  return { state, saveFailed, save, flush };
}
