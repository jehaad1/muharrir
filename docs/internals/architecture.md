# Architecture

How the parts fit together and why they are the way they are. The other files in this folder go into detail.

## 1. Goals

| Goal | What follows from it |
| --- | --- |
| A page of blocks, a document, an article and a comment box | One schema and one engine. The differences are presets: lists of features |
| Every part can be switched off | Everything is a feature with an id. Off means no schema, no menu row, no shortcut and no paste rule |
| Good without setup, open to change | An engine without an interface, React parts on top, and `<Editor>` that joins them. Styling through variables and cascade layers |
| React, Next.js and Expo | Plain React for the web. Public data is JSON, so it can cross a native bridge |
| Any backend | Adapters. No package depends on a hosting service |
| Arabic and English in one document | Direction per block, logical CSS, folding in search |
| Long documents | Work per key does not grow with the document |

## 2. The engine

Muharrir is built on TipTap 3 and ProseMirror. ProseMirror has a tested document model, tables, input methods and collaboration, and TipTap adds commands, input rules and Markdown. Both have the MIT license.

The product-level blocks and marks are our own. So are the parts that did not hold up in measurements: block ids, resizing table columns from right to left, and search. Hosts import only `@muharrir/*`, so one version of ProseMirror is on the page.

## 3. Packages and their direction

```
@muharrir/styles     CSS only                                   depends on nothing
@muharrir/core       the engine, no React, DOM optional         depends on nothing of ours
@muharrir/react      the editor and its interface               core
@muharrir/collab     Yjs and Convex sync, presence              core, react
@muharrir/ai         provider, suggestions, assistant, agent    core, react
@muharrir/database   database block and views                   core, react
@muharrir/expo       the editor for Expo DOM components         core, react
@muharrir/export     DOCX, CSV, XLSX                            core
@muharrir/testing    fixtures, drivers and contracts            core
@muharrir/tools      private: checks and generators
```

The `layering` check enforces this. `core` has no React and no DOM globals. Optional packages are never imported by `core` or by the interface in `react`.

## 4. At run time

1. Resolve the features: preset, `features`, `extend`, then requirements and conflicts.
2. Build the registries: menus, keys, input rules, paste, messages, agent descriptions.
3. Build the TipTap extensions and the ProseMirror schema.
4. Load the content: parse, migrate, validate, normalize, give ids. Problems go to `onLoadIssues`.
5. Attach the adapters and emit `ready`.

### 4.1 What `ready` means

Every block has an id. The content is valid and problems were reported. The undo history was chosen once: ProseMirror's or the one of Yjs, never both.

### 4.2 The path of a transaction

| Order | Step | Job |
| --- | --- | --- |
| 1 | Mode guard | Refuses edits that the mode or a locked block does not allow |
| 2 | Limits guard | Characters, blocks and depth |
| 3 | Block ids | Repairs changed ranges only. Never touches remote changes |
| 4 | Features | Input rules, keys, lists, tables, uploads, toggles |
| 5 | Decorations | Search hits, cursors, suggestions, comments. Never part of the content |
| 6 | History | One of the two |
| 7 | Change scheduler | Counts the version and plans one `change` event. Serializes nothing |

### 4.3 A key press

ProseMirror makes a transaction, it passes the steps above, and the DOM is patched. React components recompute small values and draw only when one changed. After 400 ms without changes the host gets `onChange`, and pays for `getJSON()` only if it calls it.

### 4.4 An upload

The files become placeholder blocks in one transaction. The manager asks the host to sign each file, sends it, and reports progress. When it is done, the block is found by its `uploadId`, even if it has moved, and gets the final address. The swap is not an undo step of its own.

### 4.5 Ways to extend

From the least to the most power: options, replaced parts of the interface (`slots`, `components`, `classNames`), own features with `defineFeature`, and `editor.tiptap`. The last one is outside the stability promise.

### 4.6 Editors inside editors

A page can hold editors inside blocks, in a side panel or in a comment box. Each has its own schema, history and selection. Theme, language, uploader and policy come from the page. See [`nested-editors.md`](nested-editors.md).

## 5. Decisions

| Id | Decision | Reason |
| --- | --- | --- |
| ADR-01 | TipTap 3 on ProseMirror | MIT license, tested engine, full access underneath |
| ADR-02 | Containers are nodes. Paragraphs have no children | HTML, Markdown and the clipboard keep their meaning |
| ADR-03 | Plain CSS with variables and cascade layers | Works in any app, and a host can override it without `!important` |
| ADR-04 | State lives in the editor, not in modules | Several editors on one page |
| ADR-05 | Sync is an adapter | Yjs and operational transform have different strengths |
| ADR-06 | Own comments, mentions and media | The same attributes and agent descriptions everywhere |
| ADR-07 | Rare libraries load when they are needed | Equations and regular expressions are large |
| ADR-08 | Uploads in two steps: the host signs, the browser sends | Keys stay on the server, progress is real, and it works through the Expo bridge |
| ADR-09 | `dir="auto"` for each block | Mixed documents are correct without a mode |
| ADR-10 | Tabs, routing, publishing and permissions belong to the host | An editor cannot decide them |
| ADR-11 | AI goes through your proxy | The key never reaches a browser |
| ADR-12 | Page breaks, but no real pagination | Pagination while typing is a different product |
| ADR-13 | Versioned schema, newer documents open read-only | An old editor cannot damage a new document |
| ADR-14 | A registry of keys that finds conflicts | Two features must not claim one shortcut |
| ADR-15 | Own block ids, assigned at once | The TipTap extension was quadratic and asynchronous |
| ADR-16 | Own column resizing | The one in `prosemirror-tables` does nothing from right to left |
| ADR-17 | No `content-visibility` on editable text | It places the caret wrongly |
| ADR-18 | ES modules only, one version for all packages | Two copies of a context or of ProseMirror break a page |
| ADR-19 | Toggles open and close for one reader | Opening a toggle is not an edit |
| ADR-20 | A generated palette with a contrast gate | Every pair meets WCAG AA |
| ADR-21 | Edge cases are rows with ids, and tests name them | "Handled" can be checked |
| ADR-22 | Own dragging with pointer events | Native dragging has no touch support |
| ADR-23 | One module measures layout | Menus are in the right place under zoom and transforms |
| ADR-24 | Own search | Folding of Arabic and accents, exact positions, replace-all in one step |
| ADR-25 | TipTap and ProseMirror are imported only in `packages/core/src/kernel` | One seam to change if the engine changes |
| ADR-26 | A lossless contract with reports | Nothing disappears in silence |
| ADR-27 | Nothing but `<Content>` in lists | An editor per row is too expensive |
| ADR-28 | Budgets for size, speed and dependencies | Limits that nobody checks are not limits |
