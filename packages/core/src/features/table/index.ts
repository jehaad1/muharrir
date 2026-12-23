import { type CommandProps, KernelExtensionBuilder } from "../../kernel/index.ts";
import { isInTable, Table, TableCell, TableHeader, TableRow } from "../../kernel/tables.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { type BlockAttrs, type ColorValue, sanitizeColor } from "../../schema/attrs.ts";
import { tableCellDragPlugin } from "./cell-drag.ts";
import { tableContext } from "./context.ts";
import { tableEdgeSelectionPlugin } from "./edge-selection.ts";
import { tableKeyCommands } from "./keys.ts";
import { tableScopePlugin } from "./scope.ts";
import { tableStructureCommands } from "./structure.ts";
import { columnWidthCommands, readCellWidth } from "./widths.ts";

/** Options of the table feature. */
export interface TableOptions {
  /** Tables with more cells than this are refused on insert/paste (`docs/internals/schema.md §9`, EC-TBL-13). */
  readonly maxCells: number;
  /** Smallest column width in px (resize and `setColumnWidth` clamp to it). */
  readonly minColumnWidth: number;
  /** Rows created by `insertTable` when none are given. */
  readonly defaultRows: number;
  /** Columns created by `insertTable` when none are given. */
  readonly defaultCols: number;
  /** Row and column handles: press to select, with a menu. The commands behind them stay available when this is off. */
  readonly grips: boolean;
  /** Drag a handle to move its row or column. */
  readonly reorder: boolean;
  /** "+" at the edges: press to add one row or column, drag to add several. */
  readonly addHandles: boolean;
  /** Cell, row and column colors in the menu. */
  readonly colors: boolean;
}

/** Table attributes. */
export type TableAttrs = Pick<BlockAttrs, "id" | "dir">;
/** Cell / header-cell attributes. */
export interface TableCellAttrs {
  readonly colspan: number;
  readonly rowspan: number;
  /** Column widths in px, one per spanned column, or `null` (auto). */
  readonly colwidth: readonly number[] | null;
  readonly align: "left" | "center" | "right" | null;
  readonly background: ColorValue | null;
}

// Blocks a cell may hold. Tables are deliberately absent (EC-TBL-06: no table in a table); `paragraph` is first so
// an empty cell is filled with one.
// module-state-ok: immutable list
const CELL_BLOCKS: readonly (readonly [feature: string, node: string])[] = [
  ["paragraph", "paragraph"],
  ["heading", "heading"],
  ["blockquote", "blockquote"],
  ["bulletList", "bulletList"],
  ["orderedList", "orderedList"],
  ["taskList", "taskList"],
  ["codeBlock", "codeBlock"],
  ["callout", "callout"],
  ["divider", "divider"],
  ["math", "mathBlock"],
  ["island", "island"],
  ["image", "image"],
  ["video", "video"],
  ["audio", "audio"],
  ["file", "file"],
];

const clampSpan = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 ? Math.min(n, 50) : 1;
};

/** Column widths: finite integers in a sane range, one per spanned column; anything else means "auto". */
function sanitizeWidths(value: unknown, span: number, min: number): number[] | null {
  if (!Array.isArray(value) || value.length !== span) return null;
  const out: number[] = [];
  for (const w of value) {
    if (typeof w !== "number" || !Number.isFinite(w)) return null;
    out.push(Math.max(min, Math.min(2000, Math.round(w))));
  }
  return out;
}

function sanitizeCell(min: number) {
  return (a: Readonly<Record<string, unknown>>): Record<string, unknown> => {
    const colspan = clampSpan(a["colspan"]);
    const align =
      a["align"] === "left" || a["align"] === "center" || a["align"] === "right"
        ? a["align"]
        : null;
    return {
      ...a,
      colspan,
      rowspan: clampSpan(a["rowspan"]),
      colwidth: sanitizeWidths(a["colwidth"], colspan, min),
      align,
      background: sanitizeColor(a["background"]),
    };
  };
}

/**
 * Tables (`docs/internals/schema.md §4.7`, `docs/internals/behaviors.md §4.6`): `prosemirror-tables` through TipTap's table nodes, with our own rules on
 * top — no nested tables, sanitized spans/widths/colors, GFM Markdown when expressible, column widths written by our
 * direction-aware resize controller in the UI layer (the stock resize plugin does nothing in RTL).
 */
export const table: FeatureDefinition<"table", TableOptions> = /* @__PURE__ */ defineFeature({
  id: "table",
  selectionContexts: { table: tableContext },
  group: "structure",
  requires: ["paragraph"],
  nodes: ["table", "tableRow", "tableCell", "tableHeader"],
  options: {
    maxCells: 5000,
    minColumnWidth: 40,
    defaultRows: 3,
    defaultCols: 3,
    grips: true,
    reorder: true,
    addHandles: true,
    colors: true,
  },
  blockAttrs: { types: ["table"], keys: ["id", "dir"] },
  keymap: {
    tab: {
      keys: ["Tab"],
      description: "Next cell; in the last cell add a row",
      command: "tableTab",
      stage: 3,
      contexts: ["tableCell", "tableHeader"],
    },
    shiftTab: {
      keys: ["Shift-Tab"],
      description: "Previous cell; in the first cell leave the table",
      command: "tableShiftTab",
      stage: 3,
      contexts: ["tableCell", "tableHeader"],
    },
    rowBelow: {
      keys: ["Mod-Alt-ArrowDown"],
      description: "Insert row below",
      command: "addRowAfter",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    rowAbove: {
      keys: ["Mod-Alt-ArrowUp"],
      description: "Insert row above",
      command: "addRowBefore",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    columnAfter: {
      keys: ["Mod-Alt-ArrowRight"],
      description: "Insert column after",
      command: "addColumnAfter",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    moveRowUp: {
      keys: ["Mod-Alt-Shift-ArrowUp"],
      description: "Move row up",
      command: "moveRowUp",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    moveRowDown: {
      keys: ["Mod-Alt-Shift-ArrowDown"],
      description: "Move row down",
      command: "moveRowDown",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    moveColumnBefore: {
      keys: ["Mod-Alt-Shift-ArrowLeft"],
      description: "Move column before",
      command: "moveColumnBefore",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    moveColumnAfter: {
      keys: ["Mod-Alt-Shift-ArrowRight"],
      description: "Move column after",
      command: "moveColumnAfter",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
    columnBefore: {
      keys: ["Mod-Alt-ArrowLeft"],
      description: "Insert column before",
      command: "addColumnBefore",
      stage: 4,
      contexts: ["tableCell", "tableHeader"],
    },
  },
  agent: {
    description:
      "A grid of rows and columns; cells hold blocks (no nested tables). Header row/column, merged cells, colors.",
    attrs: {
      colspan: "columns spanned",
      rowspan: "rows spanned",
      colwidth: "px widths",
      align: "left|center|right",
      background: "color token",
    },
  },
  fidelity: [
    { format: "markdown", drops: ["colwidth", "colspan", "rowspan", "background", "dir"] },
  ],
  sanitize: {
    nodes: {
      tableCell: (a) => sanitizeCell(40)(a),
      tableHeader: (a) => sanitizeCell(40)(a),
    },
  },
  extensions: (ctx) => {
    const content = `(${CELL_BLOCKS.filter(([feature]) => ctx.enabled.has(feature))
      .map(([, node]) => node)
      .join(" | ")})+`;
    const cellAttrs = (parent: (() => Record<string, unknown>) | undefined) => ({
      ...(parent?.() ?? {}),
      colwidth: { default: null, parseHTML: readCellWidth },
      background: {
        default: null,
        parseHTML: (el: HTMLElement) => sanitizeColor(el.getAttribute("data-bg")),
        renderHTML: (a: Record<string, unknown>) => {
          const v = a["background"];
          if (typeof v !== "string") return {};
          // Tokens style through `[data-bg]` rules; a custom hex is re-checked here because commands can set attributes without going through the load-time sanitizer.
          return {
            "data-bg": v,
            ...(/^#[0-9a-f]{3,8}$/i.test(v) ? { style: `background-color:${v}` } : {}),
          };
        },
      },
    });
    const minWidth = ctx.options.minColumnWidth;
    return [
      Table.configure({ resizable: false, renderWrapper: false, cellMinWidth: minWidth }).extend({
        addAttributes() {
          return {
            id: {
              default: null,
              parseHTML: () => null,
              renderHTML: (a: Record<string, unknown>) => (a["id"] ? { "data-id": a["id"] } : {}),
            },
            dir: {
              default: null,
              parseHTML: (el: HTMLElement) => el.getAttribute("dir"),
              renderHTML: (a: Record<string, unknown>) => (a["dir"] ? { dir: a["dir"] } : {}),
            },
          };
        },
        addCommands() {
          const parent = this.parent?.() ?? {};
          const { maxCells, defaultRows, defaultCols } = ctx.options;
          type Insert = (o?: { rows?: number; cols?: number; withHeaderRow?: boolean }) => unknown;
          const insert = parent["insertTable"] as Insert | undefined; // as-ok: TipTap command factory
          // Refuse before building anything: a 100x100 table is a mistake, not a request (EC-TBL-13).
          const guarded: Insert = (o) => {
            const cells = (o?.rows ?? defaultRows) * (o?.cols ?? defaultCols);
            return cells > maxCells || !insert ? () => false : insert(o);
          };
          // Deleting the only row/column deletes the table (undoable) instead of leaving a 0-row table (EC-TBL-04).
          const orDeleteTable =
            (name: string): ((...a: unknown[]) => (p: CommandProps) => boolean) =>
            (...a) =>
            (props) => {
              const base = parent[name] as
                | ((...x: unknown[]) => (p: CommandProps) => boolean)
                | undefined; // as-ok: TipTap command factory
              if (base?.(...a)(props)) return true;
              return isInTable(props.state) ? props.commands.deleteTable() : false;
            };
          // Attributes set through commands skip the load-time sanitizer: clean them here (color, alignment).
          type SetAttr = (name: string, value: unknown) => unknown;
          const setAttr = parent["setCellAttribute"] as SetAttr | undefined; // as-ok: TipTap command factory
          const cleaned: SetAttr = (name, value) => {
            const clean = sanitizeCell(minWidth)({ [name]: value })[name];
            return setAttr ? setAttr(name, clean) : () => false;
          };
          return {
            ...parent,
            setCellAttribute: cleaned,
            insertTable: guarded,
            deleteRow: orDeleteTable("deleteRow"),
            deleteColumn: orDeleteTable("deleteColumn"),
            ...columnWidthCommands(minWidth),
            ...tableStructureCommands(),
            ...tableKeyCommands(),
          } as never; // as-ok: merged command table
        },
      }),
      // The built-in UI flags travel on the table's schema spec (read by `tableContext`). A separate extension: an
      // `extendNodeSchema` on the Table extension itself would replace TipTap's own (`tableRole`).
      KernelExtensionBuilder.create({
        name: "muharrirTableUi",
        extendNodeSchema: (extension: { name: string }): Record<string, unknown> =>
          extension.name === "table"
            ? {
                muharrirTableUi: {
                  grips: ctx.options.grips,
                  reorder: ctx.options.reorder,
                  addHandles: ctx.options.addHandles,
                  colors: ctx.options.colors,
                },
              }
            : {},
      }),
      // Above `muharrirBehaviors` (900): inside a cell, Tab moves between cells instead of indenting the block.
      KernelExtensionBuilder.create({
        name: "muharrirTableKeys",
        priority: 950,
        addKeyboardShortcuts() {
          const e = this.editor;
          // Read `commands` per key press: TipTap binds it to the state at access time.
          const call = (name: string) => (): boolean => {
            const cmds = e.commands as unknown as Record<string, (() => boolean) | undefined>; // as-ok: our own commands
            return cmds[name]?.() ?? false;
          };
          return {
            Tab: call("tableTab"),
            "Shift-Tab": call("tableShiftTab"),
            "Mod-Alt-ArrowDown": call("addRowAfter"),
            "Mod-Alt-ArrowUp": call("addRowBefore"),
            "Mod-Alt-ArrowRight": call("addColumnAfter"),
            "Mod-Alt-ArrowLeft": call("addColumnBefore"),
            "Mod-Alt-Shift-ArrowUp": call("moveRowUp"),
            "Mod-Alt-Shift-ArrowDown": call("moveRowDown"),
            "Mod-Alt-Shift-ArrowLeft": call("moveColumnBefore"),
            "Mod-Alt-Shift-ArrowRight": call("moveColumnAfter"),
          };
        },
      }),
      KernelExtensionBuilder.create({
        name: "muharrirTableScope",
        addProseMirrorPlugins: () => [
          tableScopePlugin(),
          tableEdgeSelectionPlugin(),
          tableCellDragPlugin(),
        ],
      }),
      TableRow,
      TableHeader.extend({
        content,
        addAttributes() {
          return cellAttrs(this.parent as never);
        },
      }),
      TableCell.extend({
        content,
        addAttributes() {
          return cellAttrs(this.parent as never);
        },
      }),
    ];
  },
});
