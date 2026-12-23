import type { MuharrirEditor } from "@muharrir/core";

/** What the touch toolbar shows items for. */
export type MobileContext = "text" | "selection" | "table";

/** The context for the current selection: a text range, a table cell (or several), or a plain caret. */
export function mobileContext(
  editor: MuharrirEditor,
  range: { readonly empty: boolean },
): MobileContext {
  const table = editor.selection.table();
  if (table && (range.empty || table.cellSelection)) return "table";
  return range.empty ? "text" : "selection";
}
