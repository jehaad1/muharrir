import type { MuharrirEditor, Thread } from "@muharrir/core";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

// module-state-ok: immutable empty list (stable snapshot identity for useSyncExternalStore)
const NONE: readonly Thread[] = [];
const noop = (): (() => void) => () => undefined;

/**
 * The threads of the editor's comment store (empty without one).
 * @example
 * ```tsx
 * import { useEditor, useThreads } from "@muharrir/react";
 *
 * export const Count = () => <span>{useThreads(useEditor()).length}</span>;
 * ```
 */
export function useThreads(editor: MuharrirEditor): readonly Thread[] {
  const store = editor.comments.store;
  return useSyncExternalStore(
    store ? store.threads.subscribe : noop,
    store ? store.threads.getSnapshot : () => NONE,
    () => NONE,
  );
}

/**
 * Which threads still have their anchor, recomputed only after the document settles (never per keystroke).
 * `orphaned` are the ones whose text or block is gone.
 */
export function useAnchoredThreads(
  editor: MuharrirEditor,
  delayMs = 250,
): { readonly orphaned: ReadonlySet<string> } {
  const threads = useThreads(editor);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let version = editor.version;
    const off = editor.subscribe(() => {
      if (editor.version === version) return;
      version = editor.version;
      clearTimeout(timer);
      timer = setTimeout(() => setTick((n) => n + 1), delayMs);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [editor, delayMs]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` re-runs the scan after the document changed
  const orphaned = useMemo(
    () => new Set(editor.comments.orphans().map((t) => t.id)),
    [editor, threads, tick],
  );
  return { orphaned };
}
