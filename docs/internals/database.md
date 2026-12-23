# Databases

`@muharrir/database` shows rows from your database inside a document. The setup is in the [recipe](../recipes/database.md).

## 1. The block is a reference

The node has an id of a database and an id of a view. Rows are never in the document. If they were, each change of a cell would be a change of the document, and permissions for rows would be impossible.

The consequences: copying a block makes a second window on the same data. "Duplicate with data" asks the adapter. Filters that a person tries out are theirs until they save them to the view. What opens a row is a callback.

## 2. Data

Fields, rows, views and queries are JSON. The types are in `packages/database/src/model.ts`. Field types: text, number, select, multi-select, date, checkbox, URL, email, phone, person, files, rating, formula, relation, rollup, and the four kinds of created and updated.

A relation can have a reverse field in the other database.

## 3. The adapter

`DatabaseAdapter` has two reactive reads (`schema`, `rows`), the writes, and `can(action)`. Reads return a store: a snapshot and a subscription. `evaluateQuery` filters, sorts and groups rows for adapters that load everything. `memoryDatabaseAdapter` is for demos and tests.

`can()` only shapes the interface. Your backend must check.

## 4. Views

Table, board, list, gallery, calendar (month, week, day), timeline and chart. Rows, cards and lanes are windowed, so only what is visible is drawn. Every drag has a way with the keyboard or a click. A chart has a table with the same numbers.

Tables follow the ARIA grid pattern. Because rows are placed absolutely, they are not a `<table>`.

## 5. Formulas

```
prop("Price") * prop("Qty") * (1 - prop("Discount"))
if(prop("Status") == "Done", "Closed", "Open")
```

A formula is parsed to a tree and evaluated by our own code. There is no `eval`. Steps and depth have limits. An error is a value that is shown in the cell. Fields are named, and renaming a field rewrites the formulas that use it. A cycle is found and shown.

Functions: `sum round abs min max floor ceil pow sqrt toNumber`, `concat length lower upper replace contains slice format join count`, `if and or not empty`, `now today dateAdd dateBetween formatDate year month day weekday`.

## 6. Inside a document

| Topic | Rule |
| --- | --- |
| Events | The document ignores keys and pointers inside the database |
| Selection | A click on the frame selects the block. `Esc` inside returns to it |
| Dragging | The node is not `draggable`. A native drag would cancel the pointer events of the cards |
| Undo | While the focus is in the database, undo is its own stack. Elsewhere it is the document's |
| Static pages | `<Content databases>` draws a snapshot. No script is needed |
| Loading | The code of the views is loaded with the first database |
| AI | `databaseAiSource` gives the agent read access through the same adapter |

## 7. Edge cases

| Case | What happens |
| --- | --- |
| The database is gone or forbidden | The block says so. The document is not touched |
| A field changes its type | Values that cannot be converted are listed before the change |
| An option is deleted while cells use it | The cells show that it was removed |
| Two people edit one cell | The adapter decides. The last write wins in the memory adapter |
| Empty values | Sorted last in both directions |
| A date without a time | A calendar date, the same in every time zone |
| A date with a time | Shown in the zone of the reader. Moving it keeps the time of day when the clocks change |
| Many rows are pasted | Written in batches, with a report of what failed |

The full list is in [`edge-cases.md`](edge-cases.md) under `EC-DBE` and `EC-DBX`.
