# Tables

Tables are part of `blocks` and `document`. People can resize, move, color and merge cells, and paste a table from a spreadsheet.

<!-- demo: tables -->

## Turn them on

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" />;
```

Type `/table` to insert one. In `article`, add `features={{ table: true }}`.

## What people can do

- Point at a table and press the handle of a row or column. It selects the line and opens a menu.
- Drag a handle to move the row or column. `Esc` cancels.
- Press the "+" at an edge to add one line, or drag it to add several.
- Drag a column edge to resize it.
- Select cells by dragging, then merge them from the toolbar.
- `Tab` goes to the next cell, and adds a row after the last one.

On a touch screen the handles are hidden, and the toolbar has the same actions.

## Choose what is allowed

```tsx
import { Editor } from "@muharrir/react";

<Editor
  preset="blocks"
  features={{ table: { reorder: false, colors: false, minColumnWidth: 80, maxCells: 2000 } }}
/>;
```

`grips`, `reorder`, `addHandles` and `colors` are all on until you turn them off. A table with more than `maxCells` cells is refused when someone inserts or pastes it. The default is 5,000.

## From code

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
editor.commands.insertTable({ rows: 4, cols: 3, withHeaderRow: true });
editor.commands.addRowAfter();
editor.commands.setCellAttribute("background", "green-bg");
editor.commands.sortTable();
```

These act on the cell with the caret. Each one is one undo step.

## Tables in other formats

Markdown keeps simple tables. Merged cells and colors do not fit in Markdown, and the report says so. For Excel and CSV see [Import and export](import-export.md).

A table holds text and other blocks, but not another table. If you need typed columns, filters or a board, use a [database](databases.md).
