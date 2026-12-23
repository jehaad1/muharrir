// Table engine pieces live in their own kernel module: `prosemirror-tables` and `@tiptap/extension-table` declare side
// effects, so a bundle that merely re-exports them would ship them even without the `table` feature.

export { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
export type { TableRect } from "@tiptap/pm/tables";
export {
  addColumn,
  addRow,
  CellSelection,
  cellAround,
  findCell,
  isInTable,
  moveTableColumn,
  moveTableRow,
  removeColumn,
  removeRow,
  rowIsHeader,
  selectedRect,
  TableMap,
  tableEditingKey,
} from "@tiptap/pm/tables";
