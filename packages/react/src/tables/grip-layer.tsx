import type { MuharrirEditor } from "@muharrir/core";
import type { CSSProperties } from "react";
import type { GridLine, TableGrid } from "../geometry/table-grid.ts";
import { Icon } from "../ui/icons.tsx";
import type { Axis } from "./line-menu.ts";
import type { EdgeDrag } from "./use-edge-drag.ts";
import type { LineDrag } from "./use-line-drag.ts";

/** Thickness (px) of the grips and handles; the CSS gives them the same size through `--muharrir-table-grip`. */
const GRIP = 14;
const GAP = 3;

const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
  left: 0,
  top: 0,
  width: w,
  height: h,
  transform: `translate(${x}px, ${y}px)`,
});

/** Props of {@link GripLayer}. */
export interface GripLayerProps {
  readonly editor: MuharrirEditor;
  readonly grid: TableGrid;
  readonly grips: boolean;
  readonly addHandles: boolean;
  readonly lineDrag: LineDrag | null;
  readonly edgeDrag: EdgeDrag | null;
  readonly openAxis: Axis | null;
  readonly openIndex: number;
  readonly onGripDown: (axis: Axis, index: number, e: React.PointerEvent<HTMLElement>) => void;
  readonly onGripKey: (axis: Axis, index: number, grip: HTMLElement) => void;
  readonly onEdgeDown: (axis: Axis, e: React.PointerEvent<HTMLElement>) => void;
  readonly onEdgeKey: (axis: Axis) => void;
  readonly onEnter: () => void;
}

/** The drop line of a reorder in progress: before line `to` when moving up/before, after it when moving down/after. */
function indicator(grid: TableGrid, drag: LineDrag): CSSProperties {
  const lines: readonly GridLine[] = drag.axis === "row" ? grid.rows : grid.cols;
  const target = lines[drag.to];
  if (!target) return { display: "none" };
  const after = drag.to > drag.from;
  const visualEnd = drag.axis === "row" || !grid.rtl ? after : !after;
  const at = visualEnd ? target.start + target.size : target.start;
  return drag.axis === "row"
    ? box(grid.left, at - 1, grid.right - grid.left, 2)
    : box(at - 1, grid.top, 2, grid.bottom - grid.top);
}

/**
 * The presentational layer of the table tools, in viewport coordinates: one grip per row (at the inline start) and per
 * column (above), the "+" handles at the end of each axis, a drop line while reordering and a ghost of the lines a
 * drag would add. Everything is positioned from the measured grid; it never reads layout itself.
 */
export function GripLayer(p: GripLayerProps): React.JSX.Element {
  const { grid, editor } = p;
  const t = editor.t;
  const rtl = grid.rtl;
  const width = grid.right - grid.left;
  const height = grid.bottom - grid.top;
  const addAt = (axis: Axis, count: number): CSSProperties => {
    const unit =
      axis === "row"
        ? height / Math.max(1, grid.rows.length)
        : width / Math.max(1, grid.cols.length);
    const extent = unit * count;
    if (axis === "row") return box(grid.left, grid.bottom, width, extent);
    return box(rtl ? grid.left - extent : grid.right, grid.top, extent, height);
  };
  return (
    // The layer covers the viewport but must not catch the pointer (the portal host's `> *` rule sets `auto`): only the
    // grips and handles inside it do.
    <div
      className="muharrir-table-grips"
      style={{ pointerEvents: "none" }}
      onPointerEnter={p.onEnter}
    >
      {p.grips
        ? grid.rows.map((line, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a row is identified by its position
              key={`r${i}`}
              type="button"
              tabIndex={-1}
              className="muharrir-table-grip"
              data-axis="row"
              data-active={p.openAxis === "row" && p.openIndex === i ? "" : undefined}
              data-dragging={p.lineDrag?.axis === "row" && p.lineDrag.from === i ? "" : undefined}
              aria-label={t.t("table.rowOptions", { n: i + 1 })}
              aria-haspopup="menu"
              style={box(
                rtl ? grid.right + GAP : grid.left - GRIP - GAP,
                line.start,
                GRIP,
                line.size,
              )}
              onPointerDown={(e) => p.onGripDown("row", i, e)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  p.onGripKey("row", i, e.currentTarget);
                }
              }}
            >
              <Icon name="grip" />
            </button>
          ))
        : null}
      {p.grips
        ? grid.cols.map((line, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a column is identified by its position
              key={`c${i}`}
              type="button"
              tabIndex={-1}
              className="muharrir-table-grip"
              data-axis="column"
              data-active={p.openAxis === "column" && p.openIndex === i ? "" : undefined}
              data-dragging={
                p.lineDrag?.axis === "column" && p.lineDrag.from === i ? "" : undefined
              }
              aria-label={t.t("table.columnOptions", { n: i + 1 })}
              aria-haspopup="menu"
              style={box(line.start, grid.top - GRIP - GAP, line.size, GRIP)}
              onPointerDown={(e) => p.onGripDown("column", i, e)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  p.onGripKey("column", i, e.currentTarget);
                }
              }}
            >
              <Icon name="grip" />
            </button>
          ))
        : null}
      {p.addHandles ? (
        <>
          <button
            type="button"
            tabIndex={-1}
            className="muharrir-table-add"
            data-axis="column"
            aria-label={t.t("table.addColumnHandle")}
            style={box(rtl ? grid.left - GRIP - GAP : grid.right + GAP, grid.top, GRIP, height)}
            onPointerDown={(e) => p.onEdgeDown("column", e)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                p.onEdgeKey("column");
              }
            }}
          >
            <Icon name="plus" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            className="muharrir-table-add"
            data-axis="row"
            aria-label={t.t("table.addRowHandle")}
            style={box(grid.left, grid.bottom + GAP, width, GRIP)}
            onPointerDown={(e) => p.onEdgeDown("row", e)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                p.onEdgeKey("row");
              }
            }}
          >
            <Icon name="plus" />
          </button>
        </>
      ) : null}
      {p.lineDrag ? (
        <div className="muharrir-table-drop" style={indicator(grid, p.lineDrag)} />
      ) : null}
      {p.edgeDrag && p.edgeDrag.count > 0 ? (
        <div
          className="muharrir-table-ghost"
          data-axis={p.edgeDrag.axis}
          style={addAt(p.edgeDrag.axis, p.edgeDrag.count)}
        />
      ) : null}
      {p.edgeDrag && p.edgeDrag.count < 0 ? (
        <div
          className="muharrir-table-ghost"
          data-remove=""
          data-axis={p.edgeDrag.axis}
          style={addAt(p.edgeDrag.axis, p.edgeDrag.count)}
        />
      ) : null}
    </div>
  );
}
