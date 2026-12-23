# @muharrir/export

Word, Excel and CSV for Muharrir (محرّر), in both directions. It runs in the browser and in Node 20 or newer, and depends only on `@muharrir/core`.

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
import type { DocxOptions } from "@muharrir/export";
declare const editor: MuharrirEditor;
declare const assets: NonNullable<DocxOptions["assets"]>;
declare const file: File;
-->
```ts
import { toDocx, fromDocx, tableToCsv, tableToXlsx, csvToTable, fromXlsx } from "@muharrir/export";

const { bytes, report } = toDocx(editor.getJSON(), { title: "Plan", locale: "ar-SA", assets });
const { json, assets: images, report: lost } = await fromDocx(new Uint8Array(await file.arrayBuffer()));
editor.setContent(json);                        // then upload `images` and put their addresses in the document
```

- Each conversion returns a report of what the other format could not hold.
- Files that unpack to something far too large are refused.
- Cells that look like a formula are made safe in CSV.

It is tested with files that the tests make and damage. It has not been checked with a large collection of real Word and Excel files.

[Installing](../../INSTALL.md) shows how to add the packages to your app. The guide is [Import and export](../../docs/guide/import-export.md).
