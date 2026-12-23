# Import and export

Documents can come from Word, Excel, CSV, HTML and Markdown, and go back out to them.

<!-- demo: markdown -->

| Format | In | Out | With |
| --- | --- | --- | --- |
| JSON | yes | yes | `@muharrir/core` |
| HTML | yes | yes | `@muharrir/core` |
| Markdown | yes | yes | `@muharrir/core` |
| Word (`.docx`) | yes | yes | `@muharrir/export` |
| Excel (`.xlsx`) and CSV | yes | yes, tables | `@muharrir/export` |
| PDF | no | through the browser's Print | |

JSON keeps everything. Every other format has limits, and each function returns a report of what it could not keep.

## Word

<!-- host:
import type { JSONObject, MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const table: JSONObject;
declare const file: File;
declare const doc: JSONObject;
-->
```ts
import { fromDocx, toDocx } from "@muharrir/export";

const { bytes, report } = toDocx(editor.getJSON(), { title: "Plan" });

const imported = await fromDocx(new Uint8Array(await file.arrayBuffer()));
editor.setContent(imported.json);
```

`bytes` is the file. Put it in a `Blob` to offer it as a download.

Pictures come back in `imported.assets`. Upload them, then put the new addresses in the document.

## Tables

```ts
import { csvToTable, tableToCsv } from "@muharrir/export";

const csv = tableToCsv(table);
const back = csvToTable("name,age\nAda,36");
```

`tableToXlsx` and `fromXlsx` do the same for Excel. Cells that look like a formula are made safe on the way out, so a spreadsheet does not run them.

## HTML and Markdown

`editor.getHTML()` and `editor.getMarkdown()` give you the open document. Without an editor, use the content engine:

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
const { json } = engine.load(doc);
const html = engine.toHTML(json);
const { output, report } = engine.toMarkdown(json);
```

`load` checks the document and brings an older one up to date. Do not skip it for a document that someone else sent: `toHTML` checks again, `toMarkdown` does not.

Plain Markdown loses colors, block ids and a few other things. `report.losses` lists them.

## Files that read back exactly

Sometimes you want HTML or Markdown that people can read and that also opens again with nothing lost. Both can carry the document inside:

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
const markdown = engine.toMarkdown(doc, { sidecar: true }).output;
const page = engine.toHTMLLossless(doc);
const { json, exact } = engine.fromHTMLLossless(page);
```

`exact` is `false` when someone edited the file. Then it is read like any other HTML.

## Paste

Paste from Word, Google Docs, Notion, web pages and spreadsheets is cleaned first. Structure stays, and foreign styling goes. The `paste` option changes the rules:

```tsx
import { Editor } from "@muharrir/react";

<Editor paste={{ colors: "drop", remoteImages: "drop", lineBreaks: "paragraph" }} />;
```

- `colors` and `fonts` are `map`, `keep` or `drop`. `map` picks the nearest color of the editor.
- `remoteImages: "drop"` leaves out pictures that point at other sites.
- `markdown: "never"` keeps pasted Markdown as text.
