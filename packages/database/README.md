# @muharrir/database

Database blocks for Muharrir (محرّر): typed rows inside a document, shown as a table, board, list, gallery, calendar, timeline or chart. The rows stay in your store.

```tsx
import { Editor } from "@muharrir/react";
import { DatabaseBlocks, memoryDatabaseAdapter } from "@muharrir/database";

const adapter = memoryDatabaseAdapter();      // for trying it out; write your own for your data

<Editor preset="blocks" features={{ database: true }}>
  <DatabaseBlocks adapter={adapter} />
</Editor>;
```

- Fields can be text, number, choice, date, checkbox, link, email, phone, person, file, rating, relation, rollup or formula.
- Views have filters, sorting, groups and search. Rows and cards can be dragged, and changes can be undone.
- CSV goes in and out. Cells that look like a formula are made safe.
- `@muharrir/database/static` makes HTML for published pages.
- `databaseAiSource` lets the assistant read databases that you name.

[Installing](../../INSTALL.md) shows how to add the packages to your app. The guide is [Databases](../../docs/guide/databases.md).
