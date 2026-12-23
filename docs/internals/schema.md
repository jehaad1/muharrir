# The document

What is stored, and what the editor accepts. Machine-readable schemas for each preset are in [`docs/generated/schemas`](../generated/schemas).

## 1. Principles

- A document is TipTap JSON. It is plain JSON, so it can be stored anywhere and read without the editor.
- Every preset uses the same schema. Changing the preset needs no migration.
- The schema is the filter for foreign content. What it does not know does not get in.
- What the filter changes is reported to `onLoadIssues`.

## 2. The root

```json
{
  "type": "doc",
  "attrs": { "schemaVersion": 1, "dir": "auto" },
  "content": [{ "type": "paragraph", "attrs": { "id": "k3Jd9sLm0Qa1" }, "content": [{ "type": "text", "text": "Hello" }] }]
}
```

`schemaVersion` is the version of the schema. `dir` is `auto`, `ltr` or `rtl`. `lang` is a language tag. A document without a version counts as the current one.

## 3. Attributes

### 3.1 On blocks

| Attribute | Values |
| --- | --- |
| `id` | 12 letters and digits |
| `dir` | `ltr` or `rtl`. Without it the first letter decides |
| `lang` | A language tag |
| `textAlign` | `start`, `center`, `end`, `justify` |
| `textColor`, `backgroundColor` | A name such as `red` or `blue-bg`, or a hex color |
| `indent` | 0 to 8 |
| `lineHeight` | `tight`, `normal`, `relaxed`, `loose` or a number |
| `locked` | A local guard against edits by mistake. It is not a permission |

Color names: default, gray, brown, red, orange, yellow, green, blue, purple, pink. A name adapts to the dark theme and a hex color does not. A value outside its range is limited and reported. It is not rounded.

### 3.2 Compact JSON

`getJSON()` leaves out attributes that have their default value. `canonicalize` also sorts the keys, so two equal documents give the same text.

## 4. Nodes

### 4.1 Text

`paragraph` and `heading` (`level` 1 to 6). They hold inline content and have all block attributes.

### 4.2 Lists

`bulletList`, `orderedList` (`start`, `type`) and `taskList` hold `listItem` or `taskItem` (`checked`). An item starts with a paragraph. After it any block may follow, also another list.

### 4.3 Toggle

`toggle` holds a `toggleSummary` (inline) and a `toggleContent` (blocks). `level` makes it a heading. `open` is stored only if the editor is told to. By default opening a toggle is a matter of the reader and not an edit.

### 4.4 Quote, callout, code, divider, page break

`blockquote` (`cite`, `variant`) and `callout` (`variant`, `icon`, `iconKind`, `color`) hold blocks and are never empty. The variants of a callout are info, success, warning, danger, note, tip, neutral and custom. `codeBlock` has a `language` and holds text without marks. `divider` has a `variant`. `pageBreak` is for print.

### 4.5 Tables

`table` holds `tableRow`, and rows hold `tableCell` or `tableHeader` with `colspan`, `rowspan`, `colwidth`, `background` and `align`. Cells hold blocks and never another table.

### 4.6 Columns

`columns` (`gap`) holds two to five `column` (`width`, in percent). With one column left it becomes plain blocks.

### 4.7 Media

`image`, `video`, `audio` and `file` have `src`, a size, and what belongs to the kind: `alt` and `blurhash` for images, `poster` and playback for video, `name`, `size` and `mime` for files. Image, video and audio hold a caption with inline content. `width` is a percentage of the page. `embed` has `url` and `provider`. `bookmark` has a stored preview.

`uploadId` connects a placeholder with an upload that is running. A placeholder without a running upload is shown as interrupted.

An address may use `http`, `https`, `mailto` or `tel`, or be relative. Others are removed. `data:` images are off by default.

### 4.8 Equations, contents, unknown

`mathBlock` and `mathInline` hold LaTeX in `latex`. `toc` lists the headings between `minLevel` and `maxLevel` and stores no copy.

A node that this editor does not know, for example from a feature that is switched off, is reported. What it contains is kept where it fits.

### 4.9 Inline

| Node | Attributes |
| --- | --- |
| `mention` | `kind`, `targetId`, `label`, `href` |
| `date` | `value`, `end`, `hasTime`, `reminder` |
| `emoji` | `char`, `name`, `src` |
| `hardBreak` | |
| `noteLink` | `noteId`, `blockId`, `title` |

Each one has a text for copying and for `getText()`.

### 4.10 Nested editors and databases

`island` has the child document in `doc`, or a `docId`. See [`nested-editors.md`](nested-editors.md). `database` has the id of a database and of a view, and never the rows. See [`database.md`](database.md).

## 5. Marks

`bold`, `italic`, `underline`, `strike`, `code`, `subscript`, `superscript`, `highlight`, `textColor`, `link` and `comment`. With their features on also `fontFamily`, `fontSize`, `tag` and `due`.

- `code` allows no other mark. Subscript and superscript exclude each other.
- Typing after a link or a comment is outside of it.
- Comments may overlap.

## 6. Building documents

`build.doc`, `build.p`, `build.h`, `build.text`, `build.mark` and `build.node` in `@muharrir/core` build documents in code and in tests.

## 7. Other formats

See [`fidelity.md`](fidelity.md).

## 8. Versions and migrations

There is one version, 1. When a change needs a migration:

1. Add the step to `packages/core/src/schema/migrate.ts` and raise `CURRENT_SCHEMA_VERSION`.
2. Add documents of the old version to `packages/core/tests` as fixtures and do not change them again.
3. Test that each one opens, and that migrating twice changes nothing.

If a migration fails, the document stays as it was and opens read-only. A document from a newer version follows `allowNewer`: `readonly` (default), `preserve` or `refuse`.

With live editing, old steps must still apply. So the schema only grows within a major version.

## 9. Loading

Parse, migrate, check, normalize, give ids. Normalizing joins equal neighbors, sorts marks, gives containers their required content, limits values, and removes characters that JSON or HTML cannot hold. Running it twice gives the same result.

Pasted HTML does not pass through the load step, so every pasted slice is cleaned separately with the same rules.

## 10. Block ids

| Event | Id |
| --- | --- |
| A new block | A new id, in the same transaction |
| Split | The first part keeps it |
| Join | The first block keeps it |
| Move, or turn into another type | Stays |
| Copy, duplicate | New ids |
| Cut and paste in the same editor | Stays, if it is still free |
| Two blocks have the same id | The later one gets a new one. Never inside a remote change |

Only changed ranges are looked at, so the cost does not depend on the length of the document.

## 11. Limits

| Limit | Default |
| --- | --- |
| Blocks | 200,000 |
| Depth | 32 |
| Characters | 10,000,000 |
| JSON at load | 64 MB |

They exist so that a hostile document cannot stop the page. `limits` changes them. What is over a limit is refused or cut, and always reported.
