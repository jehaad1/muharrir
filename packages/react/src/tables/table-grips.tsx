import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorContext } from "../context/editor-context.tsx";
import { tableUiOf } from "../geometry/table-grid.ts";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { Menu } from "../ui/menu.tsx";
import { GripLayer } from "./grip-layer.tsx";
import { type Axis, type LineMenuState, lineMenuEntries, runLineChoice } from "./line-menu.ts";
import { useActiveTable } from "./use-active-table.ts";
import { useEdgeDrag } from "./use-edge-drag.ts";
import { useLineDrag } from "./use-line-drag.ts";

interface OpenMenu {
  readonly tablePos: number;
  readonly axis: Axis;
  readonly index: number;
  readonly anchor: HTMLElement;
  readonly headerOn: boolean;
  readonly background: string | null;
}

/**
 * Table tools on the surface: a grip per row and column (click = select the line and open its menu, drag = reorder),
 * "+" handles at the end of each axis (click = add one, drag = add many, drag back = remove the empty ones) and the
 * cell-color swatches. Everything funnels into the `table` feature's commands, so each gesture is one undo step; the
 * switches are the feature's options (`grips`, `reorder`, `addHandles`, `colors`).
 */
export function TableGrips({
  hoverTarget = null,
}: {
  /** The element the pointer was over when this was loaded (so the first hover is not lost). */
  readonly hoverTarget?: Element | null;
}): React.JSX.Element | null {
  const { editor, dir, rootRef, portalHost, announce } = useEditorContext();
  const selected = useEditorState(editor, (e) => e.selection.table()?.tablePos ?? null, Object.is);
  const revision = useEditorState(editor, (e) => e.revision, Object.is);
  const editable = useEditorState(editor, (e) => e.isEditable, Object.is);
  const { tablePos, grid, hold, remeasure } = useActiveTable(
    editor,
    selected,
    revision,
    hoverTarget,
  );
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const gridRef = useRef(grid);
  gridRef.current = grid;
  const posRef = useRef(tablePos);
  posRef.current = tablePos;

  useEffect(() => {
    const root = rootRef.current;
    if (root) setHost(portalHost(root).element);
  }, [rootRef, portalHost]);

  const ui = useMemo(
    () => (tablePos === null || !editor.isMounted ? null : tableUiOf(editor, tablePos)),
    [editor, tablePos],
  );
  const t = editor.t;

  const openMenu = useCallback(
    (axis: Axis, index: number, anchor: HTMLElement) => {
      const pos = posRef.current;
      if (pos === null) return;
      editor.commands.selectTableLine({ tablePos: pos, axis, index });
      const ctx = editor.selection.table();
      setMenu({
        tablePos: pos,
        axis,
        index,
        anchor,
        headerOn: ctx ? (axis === "row" ? ctx.headerRow : ctx.headerColumn) : false,
        background: ctx?.background ?? null,
      });
    },
    [editor],
  );
  const drop = useCallback(
    (axis: Axis, from: number, to: number) => {
      const pos = posRef.current;
      if (pos === null) return;
      if (!editor.commands.moveTableLine({ tablePos: pos, axis, index: from, to })) return;
      announce(t.t(axis === "row" ? "table.movedRow" : "table.movedColumn", { n: to + 1 }));
      editor.focus();
    },
    [editor, announce, t],
  );
  const lines = useCallback(
    (axis: Axis) =>
      axis === "row" ? (gridRef.current?.rows ?? []) : (gridRef.current?.cols ?? []),
    [],
  );
  const { drag, start } = useLineDrag({
    enabled: true,
    onClick: openMenu,
    onDrop: drop,
    lines,
    rtl: grid?.rtl ?? false,
  });

  const commit = useCallback(
    (axis: Axis, count: number) => {
      const pos = posRef.current;
      const g = gridRef.current;
      if (pos === null || !g) return;
      const size = axis === "row" ? g.rows.length : g.cols.length;
      if (count > 0) {
        if (editor.commands.insertTableLines({ tablePos: pos, axis, at: size, count }))
          announce(t.t(axis === "row" ? "table.addedRows" : "table.addedColumns", { count }));
      } else if (editor.commands.trimTableLines({ tablePos: pos, axis, count: -count }))
        announce(
          t.t(axis === "row" ? "table.removedRows" : "table.removedColumns", { count: -count }),
        );
      else announce(t.t("table.trimBlocked"));
      editor.focus();
    },
    [editor, announce, t],
  );
  const unit = useCallback((axis: Axis) => {
    const g = gridRef.current;
    if (!g) return 24;
    return axis === "row"
      ? (g.bottom - g.top) / Math.max(1, g.rows.length)
      : (g.right - g.left) / Math.max(1, g.cols.length);
  }, []);
  const sizeOf = useCallback(
    (axis: Axis) =>
      axis === "row" ? (gridRef.current?.rows.length ?? 1) : (gridRef.current?.cols.length ?? 1),
    [],
  );
  const edge = useEdgeDrag({ unit, size: sizeOf, rtl: grid?.rtl ?? false, onCommit: commit });

  const busy = menu !== null || drag !== null || edge.drag !== null;
  useEffect(() => {
    hold(busy);
    if (!busy) remeasure();
  }, [busy, hold, remeasure]);

  const entries = useMemo(() => {
    if (!menu || !ui || !grid) return [];
    const state: LineMenuState = {
      axis: menu.axis,
      index: menu.index,
      count: menu.axis === "row" ? grid.rows.length : grid.cols.length,
      headerOn: menu.headerOn,
      background: menu.background,
      colors: ui.colors,
      reorder: ui.reorder,
    };
    return lineMenuEntries(editor, state);
  }, [editor, menu, ui, grid]);

  if (!host || !grid || !ui || !editable || tablePos === null) return null;
  if (!ui.grips && !ui.addHandles) return null;
  const rtl = (grid.rtl ? "rtl" : dir) === "rtl";
  return createPortal(
    <>
      <GripLayer
        editor={editor}
        grid={grid}
        grips={ui.grips}
        addHandles={ui.addHandles}
        lineDrag={ui.reorder ? drag : null}
        edgeDrag={edge.drag}
        openAxis={menu?.axis ?? null}
        openIndex={menu?.index ?? -1}
        onGripDown={start}
        onGripKey={openMenu}
        onEdgeDown={edge.start}
        onEdgeKey={(axis) => commit(axis, 1)}
        onEnter={() => hold(false)}
      />
      {menu ? (
        <Menu
          open
          anchor={menu.anchor}
          items={entries}
          itemRole="menuitem"
          label={t.t(menu.axis === "row" ? "table.rowOptions" : "table.columnOptions", {
            n: menu.index + 1,
          })}
          placement={menu.axis === "row" ? (rtl ? "left-start" : "right-start") : "bottom-start"}
          offset={4}
          onDismiss={() => {
            setMenu(null);
            editor.focus();
          }}
          onSelect={(id) => {
            runLineChoice(editor, menu.tablePos, menu.axis, menu.index, id);
            setMenu(null);
          }}
        />
      ) : null}
    </>,
    host,
  );
}
