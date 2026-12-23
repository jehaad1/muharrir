import type { EditorMode, JSONObject, MuharrirEditor, PresetName } from "@muharrir/core";
import { useCallback, useEffect, useRef, useState } from "react";

/** When the child editor is created. */
export type NestedLazy = "visible" | "intent" | "eager";

/** Where the caret left the nested editor (the host moves focus to its own neighbor). */
export type NestedExit = "before" | "after" | "escape";

/** Options of {@link useNestedEditor}. */
export interface NestedEditorOptions {
  readonly preset?: PresetName;
  /** The document of the nested editor (stored by the host: an attribute, a database cell, a comment…). */
  readonly value: JSONObject | null;
  /** The content changed (debounced like every editor `change`; also flushed when the editor closes). */
  readonly onChange: (json: JSONObject) => void;
  /** `visible` (default): create when near the viewport; `intent`: on `mount()` / activation only; `eager`: now. */
  readonly lazy?: NestedLazy;
  /** A parent that is read-only makes the child read-only: pass the parent's mode (a child may be stricter, never looser). */
  readonly mode?: EditorMode;
  /** Focus left through an edge (`↑`/`←` at the start → `before`, `↓`/`→` at the end → `after`) or `Esc`. */
  readonly onExit?: (where: NestedExit) => void;
  readonly locale?: string;
}

/** What {@link useNestedEditor} returns; feed it to `<NestedEditorView>`. */
export interface NestedEditor {
  /** The live editor, or `null` while it is not created (`idle`). */
  readonly editor: MuharrirEditor | null;
  readonly status: "idle" | "mounted";
  /** Create the editor now (idempotent); `focus` puts the caret in it once it exists. */
  mount(options?: { readonly focus?: boolean }): void;
  /** Flush and destroy the editor; the static view returns. */
  unmount(): void;
  /** @internal host element observed for `lazy: "visible"`. */
  readonly hostRef: (el: HTMLElement | null) => void;
  /** @internal options the view needs. */
  readonly options: Readonly<NestedEditorOptions>;
  /** @internal */
  readonly register: (editor: MuharrirEditor | null) => void;
}

const sameJSON = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * State of an editor nested in something else (`docs/internals/nested-editors.md §3`): created lazily, destroyed on demand, `value` /
 * `onChange` with the same rules as islands (an outside change of `value` reloads the child without echoing it back).
 * Render it with `<NestedEditorView nested={…} />`, which implements the focus hand-off once.
 *
 * @example
 * const nested = useNestedEditor({ preset: "comment", value: json, onChange: save, lazy: "visible" });
 * return <NestedEditorView nested={nested} label="Note" />;
 * @since 1.0.0
 */
export function useNestedEditor(options: NestedEditorOptions): NestedEditor {
  const lazy = options.lazy ?? "visible";
  const [status, setStatus] = useState<"idle" | "mounted">(lazy === "eager" ? "mounted" : "idle");
  const [editor, setEditor] = useState<MuharrirEditor | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const latest = useRef(options);
  latest.current = options;
  /** The last document the child itself produced: a `value` equal to it is our own echo, not an outside change. */
  const written = useRef<JSONObject | null>(options.value);

  const focusNext = useRef(false);
  const mount = useCallback((opts?: { readonly focus?: boolean }): void => {
    if (opts?.focus) focusNext.current = true;
    setStatus("mounted");
  }, []);
  const unmount = useCallback((): void => {
    setEditor((current) => {
      if (current && !current.isDestroyed) {
        current.flush();
        const json = current.getJSON();
        if (!sameJSON(json, written.current)) {
          written.current = json;
          latest.current.onChange(json);
        }
      }
      return null;
    });
    setStatus("idle");
  }, []);

  useEffect(() => {
    if (status === "mounted" || lazy !== "visible" || !host) return;
    const view = host.ownerDocument.defaultView;
    if (!view || !("IntersectionObserver" in view)) {
      setStatus("mounted");
      return;
    }
    const observer = new view.IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setStatus("mounted");
      },
      { rootMargin: "400px" },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [status, lazy, host]);

  // An outside change of `value` (parent undo, remote edit) reloads the child; our own echo does not.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const value = options.value;
    if (value === null || sameJSON(value, written.current)) return;
    written.current = value;
    editor.setContent(value, { keepHistory: true, emit: false });
  }, [editor, options.value]);

  useEffect(() => {
    if (!editor) return;
    editor.setMode(options.mode ?? "edit");
  }, [editor, options.mode]);

  // Focus after the surface exists: a deferred `focus()` right after mount is the one that sticks (docs/internals/nested-editors.md §4).
  useEffect(() => {
    if (!editor || !focusNext.current) return;
    focusNext.current = false;
    const timer = setTimeout(() => {
      if (!editor.isDestroyed) editor.focus("end");
    }, 0);
    return () => clearTimeout(timer);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    return editor.on("change", (event) => {
      const json = event.getJSON();
      written.current = json;
      latest.current.onChange(json);
    });
  }, [editor]);

  const register = useCallback((next: MuharrirEditor | null): void => setEditor(next), []);
  return { editor, status, mount, unmount, hostRef: setHost, options, register };
}
