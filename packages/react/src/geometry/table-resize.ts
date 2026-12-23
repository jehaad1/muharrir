import type { MuharrirEditor } from "@muharrir/core";
import { rectOf } from "./autoscroll.ts";
import { activeElementOf } from "./dom-root.ts";

// module-state-ok: immutable interaction constants (grab zone either side of a column border, key steps in px)
const GRAB = 5;
const STEP = 8;
const STEP_BIG = 32;

/** A table cell element and the direction it lays out in. */
interface Target {
  readonly cell: HTMLTableCellElement;
  readonly rtl: boolean;
}

const isCell = (el: Element | null): el is HTMLTableCellElement =>
  el instanceof HTMLTableCellElement;

/**
 * The cell whose inline-END border is under the pointer. `prosemirror-tables`' own resize plugin hit-tests the
 * physical right edge, which is why it does nothing in RTL: here "end" is resolved per cell from its computed
 * direction, and a pointer just inside the NEXT cell's start edge counts as the previous cell's end edge.
 */
function borderAt(view: HTMLElement, e: PointerEvent): Target | null {
  const [hit] = e.composedPath(); // not `e.target`: inside a shadow root that is the host
  const target = hit instanceof Element ? hit.closest("td,th") : null;
  if (!isCell(target) || !view.contains(target)) return null;
  const rtl = getComputedStyle(target).direction === "rtl";
  const r = rectOf(target);
  const fromEnd = rtl ? e.clientX - r.left : r.right - e.clientX;
  const fromStart = rtl ? r.right - e.clientX : e.clientX - r.left;
  if (fromEnd <= GRAB) return { cell: target, rtl };
  const previous = target.previousElementSibling;
  if (fromStart <= GRAB && isCell(previous)) return { cell: previous, rtl };
  return null;
}

/** Index of the column (`<col>`) a cell ends on, from the cells before it (rowspan from rows above is ignored). */
function columnIndex(cell: HTMLTableCellElement): number {
  let index = -1;
  for (let c: Element | null = cell; c; c = c.previousElementSibling)
    if (isCell(c)) index += c.colSpan;
  return index;
}

interface Preview {
  set(width: number): void;
  restore(): void;
}

/** Live feedback while dragging: write the width straight onto the `<col>` (one transaction is committed at the end). */
function previewFor(cell: HTMLTableCellElement): Preview | null {
  const table = cell.closest("table");
  const col = table?.querySelectorAll("colgroup > col")[columnIndex(cell)];
  if (!table || !(col instanceof HTMLElement)) return null;
  const saved = { col: col.style.cssText, table: table.style.cssText };
  const cellStart = rectOf(cell).width;
  const tableStart = rectOf(table).width;
  const fixed = table.style.width !== "";
  return {
    set(width) {
      col.style.width = `${width}px`;
      col.style.minWidth = "";
      const total = `${Math.max(0, tableStart + width - cellStart)}px`;
      if (fixed) table.style.width = total;
      else table.style.minWidth = total;
    },
    restore() {
      col.style.cssText = saved.col;
      table.style.cssText = saved.table;
    },
  };
}

/** Where a cell element sits in the document (the position of the cell node). */
function cellPosition(editor: MuharrirEditor, cell: HTMLTableCellElement): number | null {
  if (!editor.isMounted) return null;
  const inside = editor.tiptap.view.posAtDOM(cell, 0);
  return inside > 0 ? inside - 1 : null;
}

/**
 * Direction-aware column resizing for tables (EC-TBL-01/02/20): pointer drag on a column border, and
 * `Alt+←/→` (8 px, `Shift` 32 px) on the column at the caret. Commits ONE `setColumnWidth` transaction per gesture.
 * Returns a disposer.
 */
export function attachTableResize(editor: MuharrirEditor, doc: Document = document): () => void {
  const win = doc.defaultView ?? window;
  let drag: { stop(cancel: boolean): void } | null = null;

  const surface = (): HTMLElement | null => (editor.isMounted ? editor.tiptap.view.dom : null);

  const onHover = (e: PointerEvent): void => {
    const view = surface();
    if (!view || drag || e.pointerType === "touch" || !editor.isEditable) return;
    const hit = borderAt(view, e);
    if (hit) view.setAttribute("data-col-resize", "");
    else view.removeAttribute("data-col-resize");
  };

  const onDown = (e: PointerEvent): void => {
    const view = surface();
    if (!view || e.button !== 0 || !editor.isEditable) return;
    const hit = borderAt(view, e);
    const at = hit ? cellPosition(editor, hit.cell) : null;
    if (!hit || at === null) return;
    e.preventDefault(); // no text selection while dragging, and the caret stays where it was
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = rectOf(hit.cell).width;
    const sign = hit.rtl ? -1 : 1;
    const preview = previewFor(hit.cell);
    const min = 40;
    let width = startWidth;
    view.setAttribute("data-col-resizing", "");

    const onMove = (m: PointerEvent): void => {
      width = Math.max(min, Math.round(startWidth + sign * (m.clientX - startX)));
      preview?.set(width);
    };
    const finish = (cancel: boolean): void => {
      win.removeEventListener("pointermove", onMove, true);
      win.removeEventListener("pointerup", onUp, true);
      win.removeEventListener("pointercancel", onCancel, true);
      win.removeEventListener("keydown", onKey, true);
      view.removeAttribute("data-col-resizing");
      drag = null;
      if (cancel || width === startWidth) preview?.restore();
      else editor.commands.setColumnWidth({ cellPos: at, width });
      editor.focus(); // the pointerdown was default-prevented: keep Ctrl+Z working
    };
    const onUp = (): void => finish(false);
    const onCancel = (): void => finish(true);
    const onKey = (k: KeyboardEvent): void => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      k.stopPropagation();
      finish(true);
    };
    win.addEventListener("pointermove", onMove, true);
    win.addEventListener("pointerup", onUp, true);
    win.addEventListener("pointercancel", onCancel, true);
    win.addEventListener("keydown", onKey, true);
    drag = { stop: finish };
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const view = surface();
    if (!view || !e.altKey || e.ctrlKey || e.metaKey || !editor.isEditable) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (!view.contains(activeElementOf(view))) return;
    const ctx = editor.selection.table();
    if (!ctx) return;
    const dom = editor.tiptap.view.nodeDOM(ctx.cellPos);
    if (!(dom instanceof HTMLTableCellElement)) return;
    const rtl = getComputedStyle(dom).direction === "rtl";
    const widen = (e.key === "ArrowRight") !== rtl;
    const step = e.shiftKey ? STEP_BIG : STEP;
    const width = Math.round(rectOf(dom).width + (widen ? step : -step));
    e.preventDefault();
    e.stopPropagation();
    editor.commands.setColumnWidth({ cellPos: ctx.cellPos, width });
  };

  doc.addEventListener("pointermove", onHover, true);
  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("keydown", onKeyDown, true);
  return () => {
    doc.removeEventListener("pointermove", onHover, true);
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("keydown", onKeyDown, true);
    drag?.stop(true);
  };
}
