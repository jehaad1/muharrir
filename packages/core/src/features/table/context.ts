import type { EditorState, ProseNode } from "../../kernel/index.ts";
import { CellSelection, isInTable, selectedRect } from "../../kernel/tables.ts";

/** What table UI needs to know about the selection (cheap; `null` outside tables). */
export interface TableContext {
  /** Document position of the table node. */
  readonly tablePos: number;
  readonly rows: number;
  readonly cols: number;
  /** Position of the cell holding the selection head. */
  readonly cellPos: number;
  /** Several cells are selected (a `CellSelection`). */
  readonly cellSelection: boolean;
  readonly canMerge: boolean;
  readonly canSplit: boolean;
  /** Is the first row of the table a header row? */
  readonly headerRow: boolean;
  /** Is the first column of the table a header column? */
  readonly headerColumn: boolean;
  /** Alignment shared by the selected cells (`null` = none or mixed). */
  readonly align: "left" | "center" | "right" | null;
  /** Background shared by the selected cells (`null` = none or mixed). */
  readonly background: string | null;
  /** Which built-in table UI pieces this editor enables (`table` feature options). */
  readonly ui: {
    readonly grips: boolean;
    readonly reorder: boolean;
    readonly addHandles: boolean;
    readonly colors: boolean;
  };
}

/** Are the cells at `cells` (positions in the table) all header cells? */
const areHeaders = (table: ProseNode, cells: readonly number[]): boolean =>
  cells.every((pos) => table.nodeAt(pos)?.type.spec["tableRole"] === "header_cell");

const tableUi = (table: ProseNode): TableContext["ui"] => {
  const flags = table.type.spec["muharrirTableUi"] as Partial<TableContext["ui"]> | undefined; // as-ok: set by the table feature
  return {
    grips: flags?.grips ?? true,
    reorder: flags?.reorder ?? true,
    addHandles: flags?.addHandles ?? true,
    colors: flags?.colors ?? true,
  };
};

/** The table context at the selection, or `null` when the selection is not inside a table. */
export function tableContext(state: EditorState): TableContext | null {
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  const tablePos = rect.tableStart - 1;
  const { table, map } = rect;
  const cellSelection = state.selection instanceof CellSelection;
  const cellPos = rect.tableStart + (map.map[rect.top * map.width + rect.left] ?? 0);
  const aligns = new Set<string | null>();
  const backgrounds = new Set<string | null>();
  let spans = false;
  for (let row = rect.top; row < rect.bottom; row++) {
    for (let col = rect.left; col < rect.right; col++) {
      const at = map.map[row * map.width + col];
      const cell = at === undefined ? null : table.nodeAt(at);
      if (!cell) continue;
      aligns.add(typeof cell.attrs["align"] === "string" ? cell.attrs["align"] : null);
      backgrounds.add(
        typeof cell.attrs["background"] === "string" ? cell.attrs["background"] : null,
      );
      if (Number(cell.attrs["colspan"]) > 1 || Number(cell.attrs["rowspan"]) > 1) spans = true;
    }
  }
  const only = aligns.size === 1 ? ([...aligns][0] ?? null) : null;
  return {
    tablePos,
    rows: map.height,
    cols: map.width,
    cellPos,
    cellSelection,
    canMerge: cellSelection && (rect.right - rect.left) * (rect.bottom - rect.top) > 1,
    canSplit: spans,
    headerRow: areHeaders(table, map.map.slice(0, map.width)),
    headerColumn: areHeaders(
      table,
      map.map.filter((_, i) => i % map.width === 0),
    ),
    align: only === "left" || only === "center" || only === "right" ? only : null,
    background: backgrounds.size === 1 ? ([...backgrounds][0] ?? null) : null,
    ui: tableUi(table),
  };
}
