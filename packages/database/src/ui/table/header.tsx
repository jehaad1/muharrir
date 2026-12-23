import { Icon, IconButton, Menu, type MenuEntry } from "@muharrir/react";
import { useState } from "react";
import type { FieldId } from "../../model.ts";
import { COLUMN } from "../../view/model.ts";
import { useDatabaseUI } from "../context.tsx";
import { useCoarsePointer } from "../hooks.ts";
import { followPress } from "../press-drag.ts";
import { type Column, gridSizes, templateOf, totalWidth } from "./layout.ts";
import { useColumnDrag } from "./use-column-drag.ts";

/** What a header menu item does (handled by the table view). */
export type ColumnAction =
  | "sortAsc"
  | "sortDesc"
  | "sortNone"
  | "hide"
  | "freeze"
  | "unfreeze"
  | "edit"
  | "moveBefore"
  | "moveAfter"
  | "summary"
  | "delete";

/** Props of {@link TableHeader}. */
export interface TableHeaderProps {
  readonly columns: readonly Column[];
  readonly sort: readonly { readonly field: FieldId; readonly dir: "asc" | "desc" }[];
  readonly allSelected: boolean;
  readonly someSelected: boolean;
  readonly onSelectAll: (on: boolean) => void;
  readonly onSort: (field: FieldId) => void;
  readonly onAction: (field: FieldId, action: ColumnAction, anchor: HTMLElement) => void;
  /** Live resize preview (`null` ends it) and the committed width. */
  readonly onResize: (field: FieldId, width: number | null, commit: boolean) => void;
  readonly frozenCount: number;
  /** Move a column to `to` (index among the visible columns); `undefined` = reordering is off. */
  readonly onReorder?: (field: FieldId, to: number) => void;
  /** The "+" cell after the last column (add fields); `undefined` = off. */
  readonly addField?: React.ReactNode;
}

/** Column headers: sort on click, menu, pointer and keyboard resize (logical: mirrored in RTL), frozen columns stick. */
export function TableHeader({
  columns,
  sort,
  allSelected,
  someSelected,
  onSelectAll,
  onSort,
  onAction,
  onResize,
  frozenCount,
  onReorder,
  addField,
}: TableHeaderProps): React.JSX.Element {
  const { t, dir, can } = useDatabaseUI();
  const coarse = useCoarsePointer();
  const [menu, setMenu] = useState<{ field: FieldId; anchor: HTMLElement } | null>(null);
  const editable = can("editView");
  const colDrag = useColumnDrag({
    columns,
    dir,
    enabled: onReorder !== undefined,
    onMove: (field, to) => onReorder?.(field, to),
  });
  const startResize = (c: Column, e: React.PointerEvent<HTMLElement>): void => {
    const win = e.currentTarget.ownerDocument.defaultView;
    if (!win || e.button !== 0) return;
    e.preventDefault();
    const from = e.clientX;
    let width = c.width;
    followPress(win, e, {
      axis: "x",
      handle: true,
      onMove: (at) => {
        width = c.width + (at.x - from) * (dir === "rtl" ? -1 : 1);
        onResize(c.field.id, width, false);
      },
      onEnd: ({ moved, apply }) => {
        if (moved) onResize(c.field.id, apply ? width : null, apply);
      },
    });
  };
  const items = (id: FieldId): MenuEntry[] => {
    const at = columns.findIndex((c) => c.field.id === id);
    const sorted = sort.find((s) => s.field === id);
    return [
      { id: "sortAsc", label: t("database.sort.asc"), checked: sorted?.dir === "asc" },
      { id: "sortDesc", label: t("database.sort.desc"), checked: sorted?.dir === "desc" },
      ...(sorted ? [{ id: "sortNone", label: t("database.sort.remove") }] : []),
      { kind: "separator", id: "s1" },
      ...(onReorder
        ? [
            { id: "moveBefore", label: t("database.column.moveBefore"), disabled: at === 0 },
            {
              id: "moveAfter",
              label: t("database.column.moveAfter"),
              disabled: at === columns.length - 1,
            },
          ]
        : []),
      ...(editable
        ? [
            { id: "hide", label: t("database.field.hide"), disabled: columns.length <= 1 },
            {
              id: frozenCount === at + 1 ? "unfreeze" : "freeze",
              label:
                frozenCount === at + 1 ? t("database.field.unfreeze") : t("database.field.freeze"),
            },
            { id: "summary", label: t("database.summary.title") },
          ]
        : []),
      ...(can("editSchema")
        ? [
            { kind: "separator", id: "s2" } as const,
            { id: "edit", label: t("database.field.edit") },
            { id: "delete", label: t("database.field.delete") },
          ]
        : []),
    ];
  };
  return (
    <div
      role="row"
      aria-rowindex={1}
      className="muharrir-db-row muharrir-db-row--head"
      style={{
        gridTemplateColumns: templateOf(columns),
        inlineSize: totalWidth(columns),
        blockSize: gridSizes(coarse).header,
      }}
    >
      <div
        role="columnheader"
        aria-colindex={1}
        className="muharrir-db-th muharrir-db-th--lead"
        data-frozen=""
        style={{ insetInlineStart: 0 }}
      >
        <label className="muharrir-db-pick">
          <input
            type="checkbox"
            aria-label={t("database.row.selectAll")}
            checked={allSelected}
            ref={(el) => {
              if (el) el.indeterminate = someSelected && !allSelected;
            }}
            onChange={(e) => onSelectAll(e.target.checked)}
          />
        </label>
      </div>
      {columns.map((c, i) => {
        const s = sort.find((x) => x.field === c.field.id);
        return (
          <div
            key={c.field.id}
            role="columnheader"
            aria-colindex={i + 2}
            aria-sort={s ? (s.dir === "asc" ? "ascending" : "descending") : "none"}
            className="muharrir-db-th"
            {...(c.frozen
              ? { "data-frozen": "", "data-edge": i === frozenCount - 1 ? "" : undefined }
              : {})}
            style={c.frozen ? { insetInlineStart: c.offset } : undefined}
          >
            <button
              type="button"
              className="muharrir-db-th__label"
              onClick={() => {
                if (!colDrag.wasDragged()) onSort(c.field.id);
              }}
              onPointerDown={onReorder ? (e) => colDrag.start(i, e) : undefined}
              onKeyDown={
                onReorder
                  ? (e) => {
                      if (!e.altKey || !e.shiftKey) return;
                      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                      e.preventDefault();
                      const forward = (e.key === "ArrowRight") === (dir === "ltr");
                      const to = i + (forward ? 1 : -1);
                      if (to >= 0 && to < columns.length) onReorder(c.field.id, to);
                    }
                  : undefined
              }
              data-dragging={colDrag.drag?.from === i ? "" : undefined}
              data-reorder={onReorder ? "" : undefined}
              title={c.field.name}
            >
              <span className="muharrir-db-th__name">{c.field.name}</span>
              {s ? (
                <Icon name="chevron-down" className="muharrir-db-th__sort" data-dir={s.dir} />
              ) : null}
            </button>
            <IconButton
              icon="chevron-down"
              label={t("database.column.menu")}
              aria-haspopup="menu"
              aria-expanded={menu?.field === c.field.id}
              className="muharrir-db-th__menu"
              onClick={(e) => setMenu({ field: c.field.id, anchor: e.currentTarget })}
            />
            {editable ? (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t("database.column.resize")}
                aria-valuenow={c.width}
                aria-valuemin={COLUMN.min}
                aria-valuemax={COLUMN.max}
                tabIndex={0}
                className="muharrir-db-th__resize"
                onPointerDown={(e) => startResize(c, e)}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
                  e.preventDefault();
                  const grow = (e.key === "ArrowRight") === (dir === "ltr");
                  onResize(c.field.id, c.width + (grow ? 16 : -16), true);
                }}
              />
            ) : null}
          </div>
        );
      })}
      {colDrag.drag ? (
        <div
          className="muharrir-db-th-drop"
          aria-hidden="true"
          style={{ insetInlineStart: dropEdge(columns, colDrag.drag.from, colDrag.drag.to) }}
        />
      ) : null}
      {addField}
      {menu ? (
        <Menu
          open
          anchor={menu.anchor}
          dir={dir}
          label={t("database.column.menu")}
          itemRole="menuitem"
          items={items(menu.field)}
          onSelect={(id) => {
            const { field, anchor } = menu;
            setMenu(null);
            onAction(field, id as ColumnAction, anchor);
          }}
          onDismiss={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}

/** Inline offset of the drop line: after the target column when moving forward, before it when moving back. */
function dropEdge(columns: readonly Column[], from: number, to: number): number {
  const target = columns[to];
  if (!target) return 0;
  return from < to ? target.offset + target.width : target.offset;
}
