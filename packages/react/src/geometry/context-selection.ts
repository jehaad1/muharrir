import type { MuharrirEditor } from "@muharrir/core";

/**
 * Preserve a range on right-click inside it; place a caret for a click outside it (BH/EC-BHV-15).
 * Prevent only the mouse selection default, leaving the native contextmenu event available.
 * @example
 * const detach = attachContextSelection(editor);
 * @since 1.0.0
 */
export function attachContextSelection(editor: MuharrirEditor): () => void {
  const surface = editor.tiptap.view.dom;
  let pending: { from: number; to: number; version: number } | null = null;
  const onMenu = (): void => {
    const range = pending;
    if (range && editor.isMounted && range.version === editor.version) {
      editor.selection.set(range.from, range.to);
      // A native context menu can change only the DOM selection. An equal PM selection
      // produces no redraw, so synchronize it explicitly after the mouse-up default.
      editor.tiptap.view.focus();
    }
  };
  const onUp = (event: MouseEvent): void => {
    if (event.button !== 2) return;
    onMenu();
    pending = null;
  };
  const onDown = (event: MouseEvent): void => {
    pending = null;
    if (event.button !== 2 || !editor.isMounted || !(event.target instanceof Element)) return;
    // A nested editable owns its selection, and interactive atom controls own their menus.
    if (event.target.closest("[contenteditable]") !== surface) return;
    const hit = editor.tiptap.view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!hit) return;
    const range = editor.selection.range();
    pending =
      !range.empty && hit.pos >= range.from && hit.pos <= range.to
        ? { from: range.from, to: range.to, version: editor.version }
        : { from: hit.pos, to: hit.pos, version: editor.version };
    event.preventDefault();
    if (range.empty || hit.pos < range.from || hit.pos > range.to) editor.selection.set(hit.pos);
    editor.tiptap.view.focus();
  };
  surface.addEventListener("mousedown", onDown);
  surface.addEventListener("contextmenu", onMenu);
  surface.addEventListener("mouseup", onUp);
  return () => {
    surface.removeEventListener("mousedown", onDown);
    surface.removeEventListener("contextmenu", onMenu);
    surface.removeEventListener("mouseup", onUp);
  };
}
