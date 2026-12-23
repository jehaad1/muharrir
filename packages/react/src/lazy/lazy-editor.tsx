import type { JSONObject, MuharrirEditor } from "@muharrir/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Editor, type EditorProps } from "../components/editor.tsx";
import { StaticBody } from "../components/static-body.tsx";
import { activeElementOf, rootOf } from "../geometry/dom-root.ts";

/** Props of {@link LazyEditor}. */
export interface LazyEditorProps
  extends Omit<EditorProps, "content" | "editor" | "documentKey" | "onJSON" | "children"> {
  /** The stored document. Updated by the component itself after every commit; pass the new value back from `onCommit`. */
  readonly content: JSONObject;
  /** The editor closed (focus left it) with this document; called once per activation, and only when it changed. */
  readonly onCommit?: (json: JSONObject) => void;
  /** Accessible name of the not-yet-editing surface (the editor names itself once live). */
  readonly label: string;
  readonly placeholderWhenEmpty?: string;
  /**
   * Also open when the static surface receives keyboard focus (Tab). Off by default: it turns every list row into a
   * place Tab walks into, so keyboard users open a row with Enter or by typing.
   */
  readonly activateOnFocus?: boolean;
}

interface Activation {
  /** Viewport point of the click that woke the editor (the caret goes there). */
  readonly point: { readonly left: number; readonly top: number } | null;
  /** The printable key that woke it (typed into the editor, so no keystroke is lost). */
  readonly key: string | null;
}

/**
 * Static first, editor on intent (`docs/internals/profiles.md §4`): shows `<Content>` (≈ 0.07 ms / 0.8 KB) and swaps in a real editor on
 * click, focus, Enter or the first printable key — synchronously, with the caret at the click point and the first
 * keystroke preserved. When focus leaves (and no overlay of the editor holds it) the editor is destroyed and the
 * static view returns with the committed content. Use it for database cells, board cards, comment lists, chat
 * message editing — anywhere a list would otherwise hold hundreds of editors.
 */
export function LazyEditor({
  content,
  onCommit,
  label,
  placeholderWhenEmpty,
  activateOnFocus = false,
  preset = "comment",
  ...editorProps
}: LazyEditorProps): React.JSX.Element {
  const [live, setLive] = useState<Activation | null>(null);
  const [current, setCurrent] = useState(content);
  const [prevProp, setPrevProp] = useState(content);
  const wrapper = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MuharrirEditor | null>(null);
  /** Set when we hand focus back after Esc: that focus must not reopen the editor. */
  const skipFocus = useRef(false);
  // A new `content` prop (another record, a remote update) replaces what is shown while nothing is being edited.
  if (prevProp !== content) {
    setPrevProp(content);
    if (!live) setCurrent(content);
  }

  const close = (): void => {
    const editor = editorRef.current;
    if (editor && !editor.isDestroyed) {
      const json = editor.getJSON();
      setCurrent(json);
      if (editor.dirty) onCommit?.(json);
    }
    editorRef.current = null;
    setLive(null);
  };
  const focusStillInside = (): boolean => {
    const el = wrapper.current;
    if (!el) return false;
    const active = activeElementOf(rootOf(el));
    if (active && (el.contains(active) || active.closest("[data-muharrir-portal]"))) return true;
    return false;
  };
  // The static view had the focus and is gone: hold it here until the editor takes it, or an Esc in between is lost.
  useLayoutEffect(() => {
    if (live) wrapper.current?.focus({ preventScroll: true });
  }, [live]);
  // After the editor mounted (its own effects run first): focus, caret at the click, replay the waking key.
  useEffect(() => {
    const editor = editorRef.current;
    if (!live || !editor) return;
    const timer = setTimeout(() => {
      if (editor.isDestroyed) return;
      editor.focus("end");
      if (live.point) editor.selection.atPoint(live.point.left, live.point.top);
      if (live.key) editor.commands.insertText(live.key);
    }, 0);
    return () => clearTimeout(timer);
  }, [live]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `close` only reads refs and stable setters
  useEffect(() => {
    if (!live) return;
    // Focus left the document entirely (tab switch, route change): commit instead of keeping a hidden editor alive.
    const onHide = (): void => {
      if (document.visibilityState === "hidden") close();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [live]);

  if (live) {
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: a focus-scope wrapper around the live editor; it only observes blur and Esc
      <div
        ref={wrapper}
        className="muharrir-root muharrir-lazy"
        data-live=""
        tabIndex={-1}
        onBlur={() => {
          // Defer: focus moves through `body` between two elements of the same widget.
          setTimeout(() => {
            if (editorRef.current && !focusStillInside()) close();
          }, 0);
        }}
        onKeyDownCapture={(e) => {
          // Esc closes the editor (spreadsheet-cell semantics) unless a typed trigger menu (`/`, `@`) is open: that
          // Esc belongs to the menu. Overlays are portalled out of the wrapper and handle their own Esc.
          if (e.key !== "Escape" || editorRef.current?.trigger.current()) return;
          e.preventDefault();
          e.stopPropagation();
          close();
          skipFocus.current = true;
          queueMicrotask(() => wrapper.current?.focus());
        }}
      >
        <Editor
          frame="none"
          width="full"
          {...editorProps}
          preset={preset}
          content={current}
          onReady={(editor) => {
            editorRef.current = editor;
            editorProps.onReady?.(editor);
          }}
        />
      </div>
    );
  }
  const empty = isEmptyDoc(current);
  const activate = (a: Activation): void => setLive(a);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable static preview of editable content, not a form control
    <div
      ref={wrapper}
      className="muharrir-root muharrir-lazy"
      role="textbox"
      aria-label={label}
      aria-multiline="true"
      tabIndex={0}
      onMouseDown={(e) => {
        // The default action of mousedown would focus the node we are about to replace; links still navigate.
        if (e.button === 0 && !(e.target instanceof Element && e.target.closest("a[href]")))
          e.preventDefault();
      }}
      onClick={(e) => {
        // Activate after the whole mouse sequence: focusing during mousedown loses to the browser's own focus step.
        if (e.button !== 0 || (e.target instanceof Element && e.target.closest("a[href]"))) return;
        activate({ point: { left: e.clientX, top: e.clientY }, key: null });
      }}
      onFocus={(e) => {
        if (skipFocus.current) skipFocus.current = false;
        else if (activateOnFocus && e.target === e.currentTarget)
          activate({ point: null, key: null });
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "Enter") {
          e.preventDefault();
          activate({ point: null, key: null });
        } else if (e.key.length === 1) {
          e.preventDefault();
          activate({ point: null, key: e.key });
        }
      }}
    >
      {empty && placeholderWhenEmpty ? (
        <p className="muharrir-lazy__placeholder">{placeholderWhenEmpty}</p>
      ) : (
        <StaticBody content={current} preset={preset} width="full" />
      )}
    </div>
  );
}

/** A document that is a single empty paragraph (or nothing). */
function isEmptyDoc(json: JSONObject): boolean {
  const blocks = json["content"];
  if (!Array.isArray(blocks) || blocks.length === 0) return true;
  if (blocks.length > 1) return false;
  const first = blocks[0] as JSONObject | undefined;
  return first?.["type"] === "paragraph" && !first["content"];
}
