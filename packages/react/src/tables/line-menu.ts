import type { MuharrirEditor } from "@muharrir/core";
import { createElement } from "react";
import { Icon } from "../ui/icons.tsx";
import type { MenuEntry } from "../ui/menu.tsx";
import { applyCellColor, cellColorEntry } from "./colors.ts";

/** Which way a line runs. */
export type Axis = "row" | "column";

/** What the line menu knows about the line it opens on. */
export interface LineMenuState {
  readonly axis: Axis;
  readonly index: number;
  readonly count: number;
  readonly headerOn: boolean;
  readonly background: string | null;
  readonly colors: boolean;
  readonly reorder: boolean;
}

/** Menu entries of a row or column grip (the same actions the toolbar and the keyboard have, plus color). */
export function lineMenuEntries(editor: MuharrirEditor, s: LineMenuState): readonly MenuEntry[] {
  const t = editor.t;
  const row = s.axis === "row";
  const icon = (name: Parameters<typeof Icon>[0]["name"]) => createElement(Icon, { name });
  const out: MenuEntry[] = [
    {
      id: "before",
      label: t.t(row ? "table.addRowAbove" : "table.addColumnBefore"),
      icon: icon(row ? "row-above" : "column-before"),
    },
    {
      id: "after",
      label: t.t(row ? "table.addRowBelow" : "table.addColumnAfter"),
      icon: icon(row ? "row-below" : "column-after"),
    },
  ];
  if (s.reorder)
    out.push(
      {
        id: "moveBefore",
        label: t.t(row ? "table.moveRowUp" : "table.moveColumnBefore"),
        icon: icon(row ? "arrow-up" : "arrow-left"),
        disabled: s.index === 0,
      },
      {
        id: "moveAfter",
        label: t.t(row ? "table.moveRowDown" : "table.moveColumnAfter"),
        icon: icon(row ? "arrow-down" : "arrow-right"),
        disabled: s.index >= s.count - 1,
      },
    );
  if (!row)
    out.push(
      { kind: "separator", id: "s-sort" },
      { id: "sortAsc", label: t.t("table.sortAsc"), icon: icon("arrow-down") },
      { id: "sortDesc", label: t.t("table.sortDesc"), icon: icon("arrow-up") },
      // Ties of this column are broken by the one next to it (multi-column sort).
      ...(s.index < s.count - 1
        ? [{ id: "sortThen", label: t.t("table.sortThenNext"), icon: icon("arrow-down") }]
        : []),
    );
  if (s.index === 0)
    out.push({
      id: "header",
      label: t.t(row ? "table.headerRow" : "table.headerColumn"),
      icon: icon(row ? "header-row" : "header-column"),
      checked: s.headerOn,
    });
  if (s.colors)
    out.push({ kind: "separator", id: "s-color" }, cellColorEntry(editor, s.background));
  out.push(
    { kind: "separator", id: "s-delete" },
    {
      id: "delete",
      label: t.t(row ? "table.deleteRow" : "table.deleteColumn"),
      icon: icon("trash"),
    },
  );
  return out;
}

/** Run a menu choice on a line: select it (a cell selection), apply the command, give the editor focus back. */
export function runLineChoice(
  editor: MuharrirEditor,
  tablePos: number,
  axis: Axis,
  index: number,
  id: string,
): void {
  const c = editor.commands;
  c.selectTableLine({ tablePos, axis, index });
  const row = axis === "row";
  if (id === "before") row ? c.addRowBefore() : c.addColumnBefore();
  else if (id === "after") row ? c.addRowAfter() : c.addColumnAfter();
  else if (id === "moveBefore") c.moveTableLine({ tablePos, axis, index, to: index - 1 });
  else if (id === "moveAfter") c.moveTableLine({ tablePos, axis, index, to: index + 1 });
  else if (id === "sortAsc" || id === "sortDesc")
    c.sortTable({ tablePos, column: index, direction: id === "sortDesc" ? "desc" : "asc" });
  else if (id === "sortThen")
    c.sortTable({ tablePos, column: index, thenBy: [{ column: index + 1 }] });
  else if (id === "header") row ? c.toggleHeaderRow() : c.toggleHeaderColumn();
  else if (id === "delete") row ? c.deleteRow() : c.deleteColumn();
  else applyCellColor(editor, id);
  editor.focus();
}
