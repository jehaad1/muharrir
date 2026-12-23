import type { EditorView } from "./pm.ts";

/** The parts of ProseMirror's view that know the browser's selection and the focus (not in its published types). */
interface NativeView {
  focused?: boolean;
  domSelectionRange?(): unknown;
  readonly domObserver?: {
    readonly currentSelection: { eq(range: unknown): boolean };
    flush(): void;
    stop(): void;
    start(): void;
  };
}

/**
 * Read the browser's caret before a key is handled (EC-SEL-21). The browser moves the caret at once (End, a click, a
 * programmatic selection) and reports it later, in `selectionchange`; a key that arrives in between would act where the
 * caret was: End and Enter in quick succession split the paragraph at its start. Costs one comparison per key when
 * nothing moved. A composition owns the selection, so its keys are left alone.
 *
 * The key is met on the window while the editor has the focus: the column resize and the open menus listen on the
 * document, ahead of the view, and ask the editor where the caret is.
 *
 * 20 ms after the focus ProseMirror puts its own caret back if the browser's is elsewhere (a browser may put it at the
 * start on focus). A key pressed in that time and not reported yet was undone by it. The same check is made here
 * instead, and once a key was pressed it takes the browser's caret.
 */
export function nativeCaretEvents(): {
  keydown(view: EditorView): boolean;
  blur(view: EditorView): boolean;
  focus(view: EditorView): boolean;
} {
  let keys = 0;
  const flush = (view: EditorView): void => {
    if (!view.composing) (view as EditorView & NativeView).domObserver?.flush();
  };
  const keydown = (view: EditorView): boolean => {
    keys++;
    flush(view);
    return false; // the key itself is handled as usual
  };
  let unlisten: (() => void) | null = null;
  const listen = (view: EditorView): void => {
    unlisten?.();
    const win = view.dom.ownerDocument.defaultView;
    const onKey = (event: Event): void => {
      if (view.isDestroyed) unlisten?.();
      else if (event.composedPath().includes(view.dom)) keydown(view);
    };
    win?.addEventListener("keydown", onKey, true);
    unlisten = () => win?.removeEventListener("keydown", onKey, true);
  };
  return {
    keydown,
    blur() {
      unlisten?.();
      return false;
    },
    focus(v) {
      listen(v);
      const view = v as EditorView & NativeView;
      const { domObserver } = view;
      if (view.focused !== false || !domObserver || !view.domSelectionRange) return false;
      // What ProseMirror does on focus; told that it is done, it starts no check of its own.
      domObserver.stop();
      view.dom.classList.add("ProseMirror-focused");
      domObserver.start();
      view.focused = true;
      const before = keys;
      setTimeout(() => {
        if (view.isDestroyed || !view.hasFocus()) return;
        if (domObserver.currentSelection.eq(view.domSelectionRange?.())) return;
        if (keys !== before) flush(view);
        else view.focus(); // already there: this only writes the caret
      }, 20);
      return false;
    },
  };
}
