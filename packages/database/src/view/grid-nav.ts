/** A cell address in the grid (indexes into the *rows list* and the *visible fields*). */
export interface CellPos {
  readonly row: number;
  readonly col: number;
}

/** Grid dimensions and reading direction. */
export interface GridDims {
  readonly rows: number;
  readonly cols: number;
  readonly dir: "ltr" | "rtl";
  /** Rows moved by PageUp/PageDown. */
  readonly page: number;
}

const clamp = (n: number, max: number): number => Math.max(0, Math.min(max, n));

/**
 * Where a navigation key moves the active cell (APG data-grid pattern). Left/Right follow the reading direction;
 * Home/End move within the row, Ctrl+Home/End to the first/last cell; the edges never wrap and never leave the grid.
 * Returns `null` for keys that are not navigation.
 *
 * @example
 * nextCell({ row: 2, col: 0 }, "ArrowRight", { rows: 10, cols: 3, dir: "rtl", page: 8 }) // { row: 2, col: 0 } (RTL: right = start)
 * @since 1.0.0
 */
export function nextCell(pos: CellPos, key: string, dims: GridDims, ctrl = false): CellPos | null {
  if (dims.rows === 0 || dims.cols === 0) return null;
  const lastRow = dims.rows - 1;
  const lastCol = dims.cols - 1;
  const forward = dims.dir === "rtl" ? -1 : 1; // the visual "right" arrow in reading terms
  switch (key) {
    case "ArrowRight":
      return { row: pos.row, col: clamp(pos.col + forward, lastCol) };
    case "ArrowLeft":
      return { row: pos.row, col: clamp(pos.col - forward, lastCol) };
    case "ArrowDown":
      return { row: clamp(pos.row + 1, lastRow), col: pos.col };
    case "ArrowUp":
      return { row: clamp(pos.row - 1, lastRow), col: pos.col };
    case "PageDown":
      return { row: clamp(pos.row + dims.page, lastRow), col: pos.col };
    case "PageUp":
      return { row: clamp(pos.row - dims.page, lastRow), col: pos.col };
    case "Home":
      return ctrl ? { row: 0, col: 0 } : { row: pos.row, col: 0 };
    case "End":
      return ctrl ? { row: lastRow, col: lastCol } : { row: pos.row, col: lastCol };
    default:
      return null;
  }
}

/** Keep a cell address valid after rows or fields were added/removed. */
export const clampCell = (pos: CellPos, dims: Pick<GridDims, "rows" | "cols">): CellPos => ({
  row: clamp(pos.row, dims.rows - 1),
  col: clamp(pos.col, dims.cols - 1),
});

/** Next cell for Tab / Shift+Tab (wraps to the next / previous row; `null` at the ends so focus can leave the grid). */
export function tabCell(
  pos: CellPos,
  dims: Pick<GridDims, "rows" | "cols">,
  back: boolean,
): CellPos | null {
  if (back) {
    if (pos.col > 0) return { row: pos.row, col: pos.col - 1 };
    return pos.row > 0 ? { row: pos.row - 1, col: dims.cols - 1 } : null;
  }
  if (pos.col < dims.cols - 1) return { row: pos.row, col: pos.col + 1 };
  return pos.row < dims.rows - 1 ? { row: pos.row + 1, col: 0 } : null;
}
