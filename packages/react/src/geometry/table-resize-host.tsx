import { useEffect } from "react";
import { useEditorContext } from "../context/editor-context.tsx";

/**
 * Direction-aware column resizing (pointer drag on a border, `Alt+←/→`; `table-resize.ts`) without a download for
 * editors that never show a table: this stub is a few listeners, and the controller is imported by the first
 * pointer move over a table cell or the first `Alt`+key inside the editor. That event, and every one that follows
 * while the controller loads, is replayed once it is attached: a key pressed right after a hover is not lost.
 */
export function TableResize(): null {
  const { editor, rootRef } = useEditorContext();
  useEffect(() => {
    const doc = rootRef.current?.ownerDocument ?? document;
    const missed: (() => void)[] = [];
    let disposed = false;
    let detach: (() => void) | undefined;
    const probe = (e: Event): void => {
      // Not `e.target`, which is the host when the editor lives in a shadow root. Pointers and keys hit elements.
      const [target] = e.composedPath() as Element[]; // as-ok: see above
      // The view may not exist yet when this effect runs (StrictMode, hydration): look it up per event.
      if (detach || !target || !editor.isMounted || !editor.tiptap.view.dom.contains(target))
        return;
      if (e.type === "keydown") {
        const k = e as KeyboardEvent; // as-ok: type checked above
        if (!k.altKey || k.ctrlKey || k.metaKey || !/^Arrow[LR]/.test(k.key)) return;
        if (!editor.isEditable || !editor.selection.table()) return;
        // Held until the controller is there: the browser would move the caret, and the wrong column would change.
        e.preventDefault();
        e.stopPropagation();
      } else if (!target.closest("td,th")) return;
      const Kind = e.constructor as typeof Event; // as-ok: an event is made by its own class, and is its own init
      missed.push(() => {
        if (target.isConnected) target.dispatchEvent(new Kind(e.type, e));
      });
      if (missed.length > 1) return;
      void import("./table-resize.ts").then((m) => {
        if (disposed) return;
        // The controller listens on the document: hand it, in order, what it missed.
        detach = m.attachTableResize(editor, doc);
        for (const replay of missed) replay();
      });
    };
    doc.addEventListener("pointermove", probe, true);
    doc.addEventListener("keydown", probe, true);
    return () => {
      disposed = true;
      doc.removeEventListener("pointermove", probe, true);
      doc.removeEventListener("keydown", probe, true);
      detach?.();
    };
  }, [editor, rootRef]);
  return null;
}
