import { ANNOUNCE_META } from "../../events/types.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { CommandProps } from "../../kernel/index.ts";
import { isInTable, selectedRect } from "../../kernel/tables.ts";
import type { SortOptions } from "../../sorting/sort.ts";
import { cellAt, sortTableRows } from "../../sorting/table-sort.ts";

/** Arguments of `commands.sortTable`; without `tablePos`/`column` the table and column of the selection are used. */
export interface SortTableArgs
  extends Pick<
    SortOptions,
    "direction" | "by" | "thenBy" | "locale" | "numeric" | "caseSensitive" | "blanksLast" | "header"
  > {
  readonly tablePos?: number;
  readonly column?: number;
}

const say = (key: MessageKey, params?: Record<string, string | number>) => ({
  key,
  ...(params ? { params } : {}),
});

/**
 * Sort a table's data rows by a column as one undo step (EC-SRT-03/04/05/11): the header rows stay on top, a table with
 * merged rows is refused with a spoken reason, and the result is announced ("Sorted 12 rows by Name, ascending").
 */
export function sortTableCommand(args: SortTableArgs = {}): (props: CommandProps) => boolean {
  return ({ state, dispatch }) => {
    let tablePos = args.tablePos;
    let column = args.column;
    if (tablePos === undefined || column === undefined) {
      if (!isInTable(state)) return false;
      const rect = selectedRect(state);
      tablePos ??= rect.tableStart - 1;
      column ??= rect.left;
    }
    const tr = state.tr;
    const report = sortTableRows(tr, tablePos, { ...args, column });
    if (report.refused) {
      dispatch?.(
        state.tr.setMeta(
          ANNOUNCE_META,
          say(report.refused === "merged-cells" ? "table.sortBlocked" : "table.sortNothing"),
        ),
      );
      return false;
    }
    if (!report.changed) return true; // already in order
    if (dispatch) {
      const headerRow = report.headerRows > 0 ? state.doc.nodeAt(tablePos)?.firstChild : null;
      const label = (headerRow ? cellAt(headerRow, column)?.textContent : "")?.trim() ?? "";
      const desc = args.direction === "desc";
      const key: MessageKey = report.mixed
        ? "table.sortedMixed"
        : desc
          ? "table.sortedDesc"
          : "table.sortedAsc";
      tr.setMeta(
        ANNOUNCE_META,
        say(key, { count: report.sorted, column: label || String(column + 1) }),
      );
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}
