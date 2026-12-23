import type { MuharrirEditor } from "@muharrir/core";
import { rectOf } from "./autoscroll.ts";

/** One column or row of a table: where it starts and how big it is, in viewport px along its axis. */
export interface GridLine {
  readonly start: number;
  readonly size: number;
}

/** The measured grid of one table (viewport px). `cols` and `rows` are in LOGICAL order: column 0 is the inline start. */
export interface TableGrid {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly rtl: boolean;
  readonly cols: readonly GridLine[];
  readonly rows: readonly GridLine[];
}

/** Boundaries closer than this (px) are the same column edge. */
const SAME_EDGE = 1.5;

/** The table element a table node renders to (the node view wraps it in `.tableWrapper`). */
export function tableElement(editor: MuharrirEditor, tablePos: number): HTMLTableElement | null {
  if (!editor.isMounted) return null;
  const dom = editor.tiptap.view.nodeDOM(tablePos);
  if (dom instanceof HTMLTableElement) return dom;
  const inner = dom instanceof Element ? dom.querySelector("table") : null;
  return inner instanceof HTMLTableElement ? inner : null;
}

/** Document position of the table that holds a DOM element (`null` outside tables). */
export function tablePosOf(editor: MuharrirEditor, el: Element): number | null {
  const table = el.closest("table");
  if (!table || !editor.isMounted) return null;
  try {
    const view = editor.tiptap.view;
    const $pos = view.state.doc.resolve(view.posAtDOM(table, 0));
    for (let d = $pos.depth; d >= 0; d--)
      if ($pos.node(d).type.spec["tableRole"] === "table") return d === 0 ? 0 : $pos.before(d);
  } catch {
    return null;
  }
  return null;
}

/**
 * Measure a table: row bands from its `<tr>`s and column bands from the cell edges of every row (spans simply
 * contribute edges that other rows share, so merged cells need no special case). Read-only, called on demand — the
 * grips and handles re-measure on scroll, resize and document changes, never per keystroke in the document.
 */
export function readTableGrid(editor: MuharrirEditor, tablePos: number): TableGrid | null {
  const table = tableElement(editor, tablePos);
  if (!table) return null;
  const box = rectOf(table);
  const rtl = getComputedStyle(table).direction === "rtl";
  const edges: number[] = [];
  const rows: GridLine[] = [];
  for (const tr of Array.from(table.rows)) {
    const r = rectOf(tr);
    rows.push({ start: r.top, size: r.height });
    for (const cell of Array.from(tr.cells)) {
      const c = rectOf(cell);
      edges.push(c.left, c.right);
    }
  }
  edges.sort((a, b) => a - b);
  const bounds: number[] = [];
  for (const e of edges) {
    const last = bounds[bounds.length - 1];
    if (last === undefined || e - last > SAME_EDGE) bounds.push(e);
  }
  const visual: GridLine[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    if (a !== undefined && b !== undefined) visual.push({ start: a, size: b - a });
  }
  return {
    left: box.left,
    right: box.right,
    top: box.top,
    bottom: box.bottom,
    rtl,
    cols: rtl ? [...visual].reverse() : visual,
    rows,
  };
}

/** The built-in UI switches of the table at `tablePos` (`table` feature options; everything on when unreadable). */
export function tableUiOf(
  editor: MuharrirEditor,
  tablePos: number,
): { grips: boolean; reorder: boolean; addHandles: boolean; colors: boolean } {
  const spec = editor.tiptap.state.doc.nodeAt(tablePos)?.type.spec["muharrirTableUi"] as
    | Partial<{ grips: boolean; reorder: boolean; addHandles: boolean; colors: boolean }>
    | undefined; // as-ok: set by the table feature
  return {
    grips: spec?.grips ?? true,
    reorder: spec?.reorder ?? true,
    addHandles: spec?.addHandles ?? true,
    colors: spec?.colors ?? true,
  };
}
