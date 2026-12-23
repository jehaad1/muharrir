# Databases

A database is a block that shows typed rows as a table, board, list, gallery, calendar, timeline or chart. The rows stay in your store. The document keeps only the id of the database and how it is shown.

<!-- demo: database -->

## Add databases

Install `@muharrir/database`, turn the feature on and give it an adapter:

```tsx
import { DatabaseBlocks, memoryDatabaseAdapter } from "@muharrir/database";
import { Editor } from "@muharrir/react";

const adapter = memoryDatabaseAdapter();

export const Page = () => (
  <Editor preset="blocks" features={{ database: true }}>
    <DatabaseBlocks adapter={adapter} />
  </Editor>
);
```

Type `/database` to make one. The memory adapter is for trying it out and is empty after a reload.

If you import single stylesheets in place of `muharrir.css`, add the files that start with `database`.

## What people can do

- Fields can be text, number, choice, date, checkbox, link, email, phone, person, file, rating, relation, rollup or formula.
- Each view has its own filters, sorting, groups and visible fields.
- Rows, cards and columns can be dragged, and most of it works with the keyboard.
- A table can be exported to CSV and filled from it.

## Your own adapter

The adapter connects the views to your data. `schema` and `rows` return a store that starts with `"loading"` and changes when the data does. The rest are functions that return a promise:

<!-- host:
import type { CellValue, DatabaseSchema, Row, RowPosition, SchemaOp, View } from "@muharrir/database";
declare const live: { schema(id: string, set: (schema: DatabaseSchema) => void): void; rows(id: string, set: (rows: readonly Row[], schema: DatabaseSchema) => void): void };
declare const call: <T = void>(name: string, args: object) => Promise<T>;
declare const role: "reader" | "writer";
-->
```ts
import { createStore } from "@muharrir/core";
import { type DatabaseAdapter, evaluateQuery, type RowPage, type SchemaState } from "@muharrir/database";

export const adapter: DatabaseAdapter = {
  schema(databaseId) {
    const store = createStore<SchemaState>("loading");
    live.schema(databaseId, (schema) => store.set(schema));
    return store;
  },
  rows(databaseId, query) {
    const store = createStore<RowPage | "loading">("loading");
    live.rows(databaseId, (rows, schema) =>
      store.set(evaluateQuery(rows, schema.fields, query, { now: Date.now(), locale: "en" })),
    );
    return store;
  },
  createRow: (databaseId, values, at) => call<string>("createRow", { databaseId, values, at }),
  updateRow: (rowId, patch) => call("updateRow", { rowId, patch }),
  deleteRows: (rowIds) => call("deleteRows", { rowIds }),
  moveRow: (rowId, at) => call("moveRow", { rowId, at }),
  updateSchema: (databaseId, ops) => call("updateSchema", { databaseId, ops }),
  saveView: (databaseId, view) => call("saveView", { databaseId, view }),
  deleteView: (databaseId, id) => call("deleteView", { databaseId, id }),
  can: () => role === "writer",
};
```

These helpers from `@muharrir/database` run on your server too:

- `evaluateQuery` filters, sorts and groups rows. Use it for small databases. For large ones, filter in your database.
- `orderBetween` gives a row its place between two others, so a move writes one row.
- `applySchemaOps` applies a change of fields to the rows, for example when a text field becomes a number.

An adapter may also have `createDatabase` for the `/` menu, `duplicateDatabase`, `restoreRows` to undo a delete, and `titles` and `databases` for relations.

`can` hides controls. Your server must check the same rights in each function.

## Open a row, and limit what people can do

<!-- host:
import type { DatabaseAdapter } from "@muharrir/database";
declare const adapter: DatabaseAdapter;
declare const router: { push(path: string): void };
-->
```tsx
import { DatabaseBlocks } from "@muharrir/database";
import { Editor } from "@muharrir/react";

const limits = { reorderFields: false, addFields: false };

export const Page = () => (
  <Editor preset="blocks" features={{ database: true }}>
    <DatabaseBlocks
      adapter={adapter}
      capabilities={limits}
      onOpenRow={(databaseId, rowId) => router.push(`/db/${databaseId}/${rowId}`)}
    />
  </Editor>
);
```

A read-only editor makes its databases read only too.

## Relations and rollups

A relation links a row to rows of another database. A rollup counts or adds up a field of those rows. Your adapter works out rollups and returns them with each page of rows in `computed`, because only it can read the other database. `computeRollups`, `reverseEdits` and `backfillEdits` do the work. When you delete a row, remove its id from the relations that point to it.

## Formulas

```text
prop("Price") * prop("Quantity")
if(prop("Done"), "Done", dateBetween(prop("Due"), today(), "days") < 0 ? "Late" : "")
```

Formulas name fields by their title, and a renamed field is updated in them. A mistake shows as a value such as `#REF`, and never stops the page.

## On a published page

See [Server rendering](ssr.md). `renderDatabaseHtml` turns the rows into HTML that needs no script.

## Ask questions about the data

The assistant can read databases that you name, and cannot change them:

<!-- host:
import type { AIProvider } from "@muharrir/ai";
declare const provider: AIProvider;
-->
```tsx
import { AIAssistant, databaseTools } from "@muharrir/ai";
import { databaseAiSource } from "@muharrir/database";

const tools = databaseTools(databaseAiSource(adapter, { databases: ["tasks"] }));

export const Assistant = () => <AIAssistant provider={provider} agent={{ tools }} />;
```

## Limits

CSV import reads up to 100,000 rows and 200 columns. Totals under a table cover the rows that are loaded. A page for each row, and forms, are yours to build.
