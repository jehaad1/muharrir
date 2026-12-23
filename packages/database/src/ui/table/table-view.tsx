import { Menu } from "@muharrir/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CellValue, FieldId, Row } from "../../model.ts";
import { cellOf, isEmpty } from "../../values.ts";
import { type CellPos, clampCell, nextCell, tabCell } from "../../view/grid-nav.ts";
import { flattenGroups, isManualOrder, setSummary, visibleFieldsOf } from "../../view/model.ts";
import { scrollTopFor, windowRange } from "../../view/window.ts";
import type { CommitMove } from "../cell-editor.tsx";
import { useDatabaseUI } from "../context.tsx";
import { FieldEditorDialog } from "../field-editor.tsx";
import { useCoarsePointer, useSize } from "../hooks.ts";
import type { ViewProps } from "../view-props.ts";
import { useRowActions } from "./actions.ts";
import { AddFieldHandle, AddRowHandle } from "./add-handles.tsx";
import { SummaryMenu, TableFooter } from "./footer.tsx";
import { GroupRow } from "./group-row.tsx";
import { TableHeader } from "./header.tsx";
import { columnsOf, gridSizes, totalWidth } from "./layout.ts";
import { type RowHandlers, rowHeight, TableRow } from "./row.tsx";
import { useDataRows, useStableHandlers } from "./row-memo.ts";
import { rowMenuItems } from "./row-menu.ts";
import { useColumnActions } from "./use-column-actions.ts";
import { useRowDrag } from "./use-row-drag.ts";
import { useTableStructure } from "./use-structure.ts";

type RowMenu = { readonly row: Row; readonly anchor: HTMLElement };

/**
 * The table view: an accessible, windowed data grid (docs/internals/database.md §4). Only visible rows exist in the DOM, so 100k rows
 * scroll without cost. Keyboard: arrows / Home / End / PageUp / PageDown move (reading direction aware), Enter or F2
 * edits, typing starts editing, Delete clears, Space toggles checkboxes, Tab moves on, Ctrl+C / V copy and paste
 * spreadsheet text, Ctrl+Z / Y undo and redo.
 */
export function TableView({
  rows,
  groups,
  total,
  hasMore,
  loadMore,
  loading,
}: ViewProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { view, fields, t, dir, history, can, ctx, announce, editView, onOpenRow } = ui;
  const vfields = useMemo(() => visibleFieldsOf(view, fields), [view, fields]);
  const [live, setLive] = useState<Readonly<Record<string, number>>>({});
  const coarse = useCoarsePointer();
  const sizes = gridSizes(coarse);
  const columns = useMemo(
    () => columnsOf(view, vfields, live, sizes.lead),
    [view, vfields, live, sizes],
  );
  const height = rowHeight(view.wrapCells, coarse);
  const summed = Object.keys(view.summary ?? {}).length > 0;
  // What the sticky header and summary rows take from the scroll viewport.
  const chrome = sizes.header + (summed ? sizes.footer : 0);
  const grouped = view.group !== undefined && groups !== null;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const items = useMemo(
    () =>
      grouped && groups
        ? flattenGroups(groups, collapsed)
        : rows.map((row) => ({ kind: "row" as const, row, group: null })),
    [grouped, groups, collapsed, rows],
  );
  const { dataRows, itemIndex, rowIndex } = useDataRows(items);
  const [active, setActive] = useState<CellPos>({ row: 0, col: 0 });
  const [editing, setEditing] = useState<{
    row: number;
    col: number;
    seed: string | undefined;
  } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const [fieldDialog, setFieldDialog] = useState<{
    fieldId: FieldId;
    mode: "edit" | "delete";
    anchor: HTMLElement;
  } | null>(null);
  const [summaryMenu, setSummaryMenu] = useState<{ field: FieldId; anchor: HTMLElement } | null>(
    null,
  );
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const size = useSize(scroller);
  const bodyRef = useRef<HTMLDivElement>(null);
  const focusRequest = useRef(false);
  const anchorRow = useRef<number | null>(null);
  const { pendingRow: pendingFocus, setPendingRow: setPendingFocus } = ui;
  const actions = useRowActions(ui, vfields, dataRows);
  const editable = can("updateRow") && !ui.readOnly;
  const dims = {
    rows: dataRows.length,
    cols: columns.length,
    dir,
    page: Math.max(1, Math.floor((size.height - chrome) / height) - 1),
  };
  const bodyViewport = Math.max(height, size.height - chrome);
  const range = windowRange({
    scrollTop,
    viewport: bodyViewport,
    rowSize: height,
    count: items.length,
  });
  const sort = view.sort ?? [];
  const manual = isManualOrder(view);
  const structure = useTableStructure(ui, vfields, dataRows, !grouped, setPendingFocus);
  const rowDrag = useRowDrag({
    body: bodyRef.current,
    scroller,
    rows: dataRows,
    height,
    enabled: editable && ui.cap.reorderRows,
    onMove: (row, at, previous) =>
      void history.moveRow(row, at, previous).then(() => announce(t("database.row.moved"))),
  });

  useEffect(() => {
    if (hasMore && !loading && range.end >= items.length - 20) loadMore();
  }, [hasMore, loading, range.end, items.length, loadMore]);
  const [nRows, nCols] = [dims.rows, dims.cols];
  useEffect(() => setActive((a) => clampCell(a, { rows: nRows, cols: nCols })), [nRows, nCols]);
  // Focus the active cell after navigation (it may need a render first when it was outside the window).
  useEffect(() => {
    if (!focusRequest.current || editing) return;
    const el = bodyRef.current?.querySelector<HTMLElement>(
      `[data-cell="${active.row}:${active.col}"]`,
    );
    if (el) {
      el.focus({ preventScroll: true });
      focusRequest.current = false;
    }
  });

  const reveal = useCallback(
    (dataRow: number): void => {
      const idx = itemIndex[dataRow];
      if (idx === undefined || !scroller) return;
      scroller.scrollTop = scrollTopFor(idx, {
        scrollTop: scroller.scrollTop,
        viewport: bodyViewport,
        rowSize: height,
      });
    },
    [itemIndex, scroller, bodyViewport, height],
  );
  // A just-created row: select it and start editing its first cell once it arrives.
  useEffect(() => {
    if (!pendingFocus) return;
    const at = dataRows.findIndex((r) => r.id === pendingFocus);
    if (at < 0) return;
    setPendingFocus(null);
    focusRequest.current = true;
    setActive({ row: at, col: 0 });
    setEditing({ row: at, col: 0, seed: undefined });
    reveal(at);
  }, [pendingFocus, dataRows, reveal, setPendingFocus]);
  const go = (pos: CellPos): void => {
    focusRequest.current = true;
    setActive(pos);
    reveal(pos.row);
  };
  const writable = (col: number): boolean => {
    const f = vfields[col];
    return (
      !!f &&
      editable &&
      !["formula", "rollup", "createdAt", "updatedAt", "createdBy", "updatedBy", "files"].includes(
        f.type,
      )
    );
  };
  const write = async (
    row: Row,
    col: number,
    value: CellValue | undefined,
    move: CommitMove,
  ): Promise<void> => {
    setEditing(null);
    const field = vfields[col];
    if (field && value !== undefined) await history.updateRow(row, { [field.id]: value });
    focusRequest.current = true;
    if (move === "down")
      setActive((a) => ({ row: Math.min(dims.rows - 1, a.row + 1), col: a.col }));
    else if (move === "right" || move === "left")
      setActive((a) => tabCell(a, dims, move === "left") ?? a);
  };
  const toggleCheckbox = (row: Row, col: number): void => {
    const f = vfields[col];
    if (f && writable(col)) void history.updateRow(row, { [f.id]: row.values[f.id] !== true });
  };
  const startEdit = (pos: CellPos, seed?: string): void => {
    const f = vfields[pos.col];
    const row = dataRows[pos.row];
    if (!f || !row || !writable(pos.col)) return;
    if (f.type === "checkbox") {
      toggleCheckbox(row, pos.col);
      return;
    }
    if (f.type === "rating") return;
    setActive(pos);
    setEditing({ ...pos, seed });
  };
  const selectRow = (row: Row, shift: boolean): void => {
    const at = dataRows.findIndex((r) => r.id === row.id);
    setSelected((cur) => {
      const next = new Set(cur);
      if (shift && anchorRow.current !== null) {
        const [a, b] = [Math.min(anchorRow.current, at), Math.max(anchorRow.current, at)];
        for (const r of dataRows.slice(a, b + 1)) next.add(r.id);
      } else if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
    anchorRow.current = at;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (
      editing ||
      (e.target as HTMLElement).closest(
        "input,select,textarea,[role=separator],[role=columnheader] button",
      )
    )
      return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSelected(new Set(dataRows.map((r) => r.id)));
      return;
    }
    const to = nextCell(active, e.key, dims, mod);
    if (to) {
      e.preventDefault();
      go(to);
      return;
    }
    const row = dataRows[active.row];
    const field = vfields[active.col];
    if (e.key === "Tab") {
      const next = tabCell(active, dims, e.shiftKey);
      if (next) {
        e.preventDefault();
        go(next);
      }
      return;
    }
    if (!row || !field) return;
    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      startEdit(active);
    } else if (e.key === " " && e.shiftKey) {
      e.preventDefault();
      selectRow(row, false);
    } else if (e.key === " " && field.type === "checkbox") {
      e.preventDefault();
      toggleCheckbox(row, active.col);
    } else if ((e.key === "Delete" || e.key === "Backspace") && writable(active.col)) {
      e.preventDefault();
      if (!isEmpty(cellOf(row, field, ctx))) void history.updateRow(row, { [field.id]: null });
    } else if (e.key === "Escape") setSelected(new Set());
    else if ((e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) && e.currentTarget) {
      e.preventDefault();
      const el = bodyRef.current?.querySelector<HTMLElement>(
        `[data-cell="${active.row}:${active.col}"]`,
      );
      if (el) setMenu({ row, anchor: el });
    } else if (field.type === "rating" && /^\d$/.test(e.key) && writable(active.col)) {
      const max = field.max ?? 5;
      void history.updateRow(row, { [field.id]: Math.min(max, Number(e.key)) || null });
    } else if (e.key.length === 1 && !mod && !e.altKey && writable(active.col)) {
      e.preventDefault();
      startEdit(active, e.key);
    }
  };

  const rowHandlers = useStableHandlers<RowHandlers>({
    activate: (pos) => {
      setActive(pos);
      anchorRow.current = pos.row;
    },
    startEdit,
    select: selectRow,
    commit: (r, col, v, move) => void write(r, col, v, move),
    cancel: () => {
      setEditing(null);
      focusRequest.current = true;
    },
    menu: (r, anchor) => {
      if (!rowDrag.wasDragged()) setMenu({ row: r, anchor });
    },
    dragStart: rowDrag.start,
    toggle: toggleCheckbox,
  });

  const { onSort, onAction, onResize } = useColumnActions(ui, vfields, structure.reorderField, {
    setLive,
    openFieldDialog: setFieldDialog,
    openSummary: setSummaryMenu,
  });

  const runRowAction = async (id: string, row: Row): Promise<void> => {
    if (id === "open") onOpenRow?.(row.id);
    else if (id === "above" || id === "below")
      setPendingFocus((await actions.insert(row, id)) ?? null);
    else if (id === "duplicate") await actions.duplicate(row);
    else if (id === "delete")
      await actions.remove(
        selected.has(row.id) ? dataRows.filter((r) => selected.has(r.id)) : [row],
      );
    if (id === "delete") setSelected(new Set());
  };

  const rowsShown = items.slice(range.start, range.end);
  const groupField = view.group ? fields.find((f) => f.id === view.group?.field) : undefined;
  const summaryField = vfields.find((f) => f.id === summaryMenu?.field);
  const label = ui.schema.name || t("database.untitled");

  return (
    <div className="muharrir-db-table" data-scroll-loaded={dataRows.length}>
      <div
        ref={setScroller}
        className="muharrir-db-scroll"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        onKeyDown={onKeyDown}
        onCopy={(e) => {
          if ((e.target as HTMLElement).closest("input,textarea")) return;
          e.preventDefault();
          e.clipboardData.setData(
            "text/plain",
            actions.copyText(
              dataRows.filter((r) => selected.has(r.id)),
              active,
            ),
          );
        }}
        onPaste={(e) => {
          if ((e.target as HTMLElement).closest("input,textarea") || !editable) return;
          e.preventDefault();
          void actions.paste(e.clipboardData.getData("text/plain"), active);
        }}
      >
        <div
          role="grid"
          aria-label={label}
          aria-rowcount={total + (summed ? 2 : 1)}
          aria-colcount={columns.length + 1}
          aria-describedby="muharrir-db-grid-hint"
          style={{ inlineSize: totalWidth(columns) }}
          className="muharrir-db-grid"
        >
          <span id="muharrir-db-grid-hint" className="muharrir-sr-only">
            {t("database.grid.hint")}
          </span>
          <TableHeader
            columns={columns}
            sort={sort}
            allSelected={dataRows.length > 0 && selected.size === dataRows.length}
            someSelected={selected.size > 0}
            onSelectAll={(on) => setSelected(on ? new Set(dataRows.map((r) => r.id)) : new Set())}
            onSort={onSort}
            onAction={onAction}
            onResize={onResize}
            frozenCount={view.frozenFields ?? 0}
            {...(ui.cap.reorderFields ? { onReorder: structure.reorderField } : {})}
            {...(ui.cap.addFields
              ? { addField: <AddFieldHandle fieldCount={fields.length} /> }
              : {})}
          />
          <div
            ref={bodyRef}
            role="rowgroup"
            className="muharrir-db-body"
            style={{ blockSize: range.total }}
          >
            {rowsShown.map((item, k) => {
              const i = range.start + k;
              if (item.kind === "group")
                return (
                  <GroupRow
                    key={`g:${item.key ?? ""}`}
                    item={item}
                    index={i}
                    top={i * height}
                    height={height}
                    columns={columns}
                    field={groupField}
                    onToggle={(key) =>
                      setCollapsed((c) => {
                        const n = new Set(c);
                        if (n.has(key)) n.delete(key);
                        else n.add(key);
                        return n;
                      })
                    }
                  />
                );
              const index = grouped ? (rowIndex.get(i) ?? 0) : i;
              return (
                <TableRow
                  key={item.row.id}
                  row={item.row}
                  index={index}
                  top={i * height}
                  height={height}
                  columns={columns}
                  activeCol={active.row === index ? active.col : null}
                  selected={selected.has(item.row.id)}
                  editingCol={editing?.row === index ? editing.col : null}
                  seed={editing?.row === index ? editing.seed : undefined}
                  draggable={editable && ui.cap.reorderRows && manual && !grouped}
                  on={rowHandlers}
                  ctx={ctx}
                  t={t}
                  users={ui.users}
                  readOnly={ui.readOnly}
                />
              );
            })}
            {rowDrag.drag ? (
              <div
                className="muharrir-db-drop"
                style={{ insetBlockStart: rowDrag.drag.target * height }}
                aria-hidden="true"
              />
            ) : null}
          </div>
          {summed ? (
            <TableFooter
              columns={columns}
              rows={dataRows}
              summary={view.summary ?? {}}
              partial={hasMore}
              rowIndex={total + 2}
              onOpen={setSummaryMenu}
            />
          ) : null}
        </div>
        {ui.cap.addRows ? (
          <AddRowHandle
            rowHeight={height}
            trailingEmpty={structure.trailingEmpty}
            onAdd={structure.addRows}
            onTrim={structure.trimRows}
          />
        ) : null}
        {loading ? (
          <div className="muharrir-db-loading" role="status">
            {t("database.loadMore")}
          </div>
        ) : null}
        {actions.pasting ? (
          <div className="muharrir-db-loading" role="status">
            {t("database.importProgress", actions.pasting)}{" "}
            <button type="button" className="muharrir-btn" onClick={actions.cancelPaste}>
              {t("database.cancel")}
            </button>
          </div>
        ) : null}
      </div>
      {menu ? (
        <Menu
          open
          anchor={menu.anchor}
          dir={dir}
          label={t("database.row.actions")}
          itemRole="menuitem"
          items={rowMenuItems(ui, menu.row)}
          onSelect={(id) => {
            const m = menu;
            setMenu(null);
            void runRowAction(id, m.row);
          }}
          onDismiss={() => {
            setMenu(null);
            focusRequest.current = true;
          }}
        />
      ) : null}
      {summaryMenu && summaryField ? (
        <SummaryMenu
          field={summaryField}
          anchor={summaryMenu.anchor}
          fn={view.summary?.[summaryField.id]}
          onPick={(fn) => editView(setSummary(view, summaryField.id, fn))}
          onClose={() => setSummaryMenu(null)}
        />
      ) : null}
      {fieldDialog ? (
        <FieldEditorDialog {...fieldDialog} onClose={() => setFieldDialog(null)} />
      ) : null}
    </div>
  );
}
