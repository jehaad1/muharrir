import { Icon, IconButton } from "@muharrir/react";
import { memo, useState } from "react";
import type { CellValue, Row } from "../../model.ts";
import { cellOf, type ValueContext } from "../../values.ts";
import type { CellPos } from "../../view/grid-nav.ts";
import { CellEditor, type CommitMove } from "../cell-editor.tsx";
import { CellView } from "../cell-view.tsx";
import type { DatabaseUI } from "../context.tsx";
import { type Column, gridSizes, templateOf, totalWidth } from "./layout.ts";
import { sameForRow } from "./row-memo.ts";

/** Props of {@link TableRow}. */
export interface TableRowProps {
  readonly row: Row;
  /** Index among the data rows (grid navigation), and the 1-based `aria-rowindex` base. */
  readonly index: number;
  readonly top: number;
  readonly height: number;
  readonly columns: readonly Column[];
  /** Column of the grid's current cell when it is in this row. */
  readonly activeCol: number | null;
  readonly selected: boolean;
  /** Column being edited in this row, and the character that started the edit. */
  readonly editingCol: number | null;
  readonly seed: string | undefined;
  readonly draggable: boolean;
  readonly on: RowHandlers;
  readonly ctx: ValueContext;
  readonly t: DatabaseUI["t"];
  readonly users: DatabaseUI["users"];
  readonly readOnly: boolean;
}

/** What a row reports to its table. */
export type RowHandlers = {
  readonly activate: (pos: CellPos) => void;
  readonly startEdit: (pos: CellPos) => void;
  readonly select: (row: Row, shift: boolean) => void;
  readonly commit: (row: Row, col: number, value: CellValue | undefined, move: CommitMove) => void;
  readonly cancel: () => void;
  readonly menu: (row: Row, anchor: HTMLElement) => void;
  readonly dragStart: (row: Row, e: React.PointerEvent<HTMLElement>) => void;
  readonly toggle: (row: Row, col: number) => void;
};

/**
 * One data row of the grid (absolutely positioned inside the virtual body). It gets everything it shows as props and
 * renders again only when one of them changes: a scroll step costs the rows that came into view, not all of them.
 */
export const TableRow: React.MemoExoticComponent<(p: TableRowProps) => React.JSX.Element> = memo(
  TableRowView,
  (a, b) => {
    const keys = Object.keys(a) as (keyof TableRowProps)[]; // as-ok: the props' own keys
    return keys.every((k) =>
      k === "ctx" ? sameForRow(a.ctx, b.ctx, a.row.id) : Object.is(a[k], b[k]),
    );
  },
);

function TableRowView(p: TableRowProps): React.JSX.Element {
  const { t, ctx, users, on } = p;
  const [cellEl, setCellEl] = useState<HTMLElement | null>(null);
  return (
    <div
      role="row"
      aria-rowindex={p.index + 2}
      aria-selected={p.selected}
      className="muharrir-db-row"
      data-selected={p.selected ? "" : undefined}
      style={{
        insetBlockStart: p.top,
        blockSize: p.height,
        gridTemplateColumns: templateOf(p.columns),
        inlineSize: totalWidth(p.columns),
      }}
    >
      <div
        role="gridcell"
        aria-colindex={1}
        className="muharrir-db-td muharrir-db-td--lead"
        data-frozen=""
        style={{ insetInlineStart: 0 }}
      >
        <label className="muharrir-db-pick">
          <input
            type="checkbox"
            aria-label={t("database.row.select")}
            checked={p.selected}
            onChange={() => undefined}
            onClick={(e) => on.select(p.row, e.shiftKey)}
          />
        </label>
        {p.draggable ? (
          <button
            type="button"
            tabIndex={-1}
            className="muharrir-db-grip"
            aria-label={t("database.row.drag")}
            onPointerDown={(e) => on.dragStart(p.row, e)}
          >
            <Icon name="grip" />
          </button>
        ) : null}
        <IconButton
          icon="more"
          label={t("database.row.actions")}
          aria-haspopup="menu"
          tabIndex={-1}
          className="muharrir-db-row__more"
          // A finger has one handle: a tap opens the menu, a drag moves the row (the grip is for the mouse).
          onPointerDown={
            p.draggable
              ? (e) => {
                  if (e.pointerType === "touch") on.dragStart(p.row, e);
                }
              : undefined
          }
          onClick={(e) => on.menu(p.row, e.currentTarget)}
        />
      </div>
      {p.columns.map((c, col) => {
        const value = cellOf(p.row, c.field, ctx);
        const isActive = p.activeCol === col;
        const isEditing = p.editingCol === col;
        const computed =
          c.field.type === "formula" ||
          c.field.type === "rollup" ||
          c.field.type === "createdAt" ||
          c.field.type === "updatedAt" ||
          c.field.type === "createdBy" ||
          c.field.type === "updatedBy";
        return (
          <div
            key={c.field.id}
            ref={isEditing ? setCellEl : undefined}
            role="gridcell"
            aria-colindex={col + 2}
            aria-readonly={computed || p.readOnly ? true : undefined}
            tabIndex={isActive ? 0 : -1}
            className="muharrir-db-td"
            data-cell={`${p.index}:${col}`}
            data-type={c.field.type}
            {...(isActive ? { "data-active": "" } : {})}
            {...(c.frozen
              ? {
                  "data-frozen": "",
                  ...(col === p.columns.filter((x) => x.frozen).length - 1
                    ? { "data-edge": "" }
                    : {}),
                }
              : {})}
            style={c.frozen ? { insetInlineStart: c.offset } : undefined}
            onMouseDown={() => on.activate({ row: p.index, col })}
            onDoubleClick={() => on.startEdit({ row: p.index, col })}
          >
            {isEditing ? (
              <CellEditor
                field={c.field}
                value={(p.row.values[c.field.id] ?? null) as CellValue}
                anchor={cellEl}
                seed={p.seed}
                onCommit={(v, move) => on.commit(p.row, col, v, move)}
                onCancel={on.cancel}
              />
            ) : (
              <div className="muharrir-db-cell">
                <CellView
                  field={c.field}
                  value={value}
                  ctx={ctx}
                  t={t}
                  users={users}
                  onToggle={
                    c.field.type === "checkbox" && !p.readOnly
                      ? () => on.toggle(p.row, col)
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Row height for the view (wrapped cells need more room; fixed so windowing needs no measuring). */
export const rowHeight = (wrap: boolean | undefined, coarse = false): number => {
  const size = gridSizes(coarse);
  return wrap ? size.rowWrap : size.row;
};
