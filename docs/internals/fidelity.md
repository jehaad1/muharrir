# What each format keeps

Content should not disappear without anybody noticing. Some formats cannot hold everything: Markdown has no text direction, and a Word file has no block ids. So a conversion either keeps everything, or tells you what it lost.

## 1. Two levels

| Level | Meaning |
| --- | --- |
| L1 | Out and back in gives the same document: ids, attributes, marks, structure and text |
| L2 | What the format can express survives. The rest is listed in the report |

Two documents are the same when their canonical JSON is the same: sorted keys and no default values. `canonicalize` and `docHash` in `@muharrir/core` do this.

## 2. Formats

| Format | Direction | Level | Notes |
| --- | --- | --- | --- |
| JSON | in and out | L1 | The format to store |
| `.muharrir` package | in and out | L1 | A zip with the document, media and comments |
| Lossless HTML | in and out | L1 | `exportHtmlLossless`, `importHtmlLossless` |
| HTML | in and out | L2 | Clean and semantic |
| Markdown with a sidecar | in and out | L1, or merged after an edit | See section 4 |
| Markdown | in and out | L2 | GitHub Flavored Markdown |
| Plain text | out | L2 | |
| Clipboard | in and out | L1 inside Muharrir, L2 from other apps | |
| DOCX, CSV, XLSX | in and out | L2 | `@muharrir/export` |

## 3. The report

A report has the `format`, the `level` and a list of `losses`. Each loss has a kind (node or mark), the type, the attributes and how often it happened. With `strict` a loss throws a `FidelityError`.

Every node and mark declares what a format cannot hold, next to its code. A new feature that forgets to do so fails a test.

What portable Markdown loses: text and block colors, direction, alignment, indent, ids, widths, and comments. Tables with merged cells and other things that Markdown has no syntax for are described per feature in the [feature reference](../generated/reference).

## 4. Markdown that people edit elsewhere

`sidecar: true` adds the canonical JSON at the end of the file, as an HTML comment with a hash of the text above it.

1. The text did not change: the document is restored exactly.
2. The text changed: blocks are matched by their content, then by their place and similarity. Matched blocks keep their id and attributes and take the new text. New blocks get new ids.
3. The report lists what was restored, reattached, added and removed, and what was ambiguous. Ambiguous blocks are never guessed.

A damaged sidecar is ignored and reported. What it contains passes through the same checks as any other input. The importer must be given to the engine. `@muharrir/core` includes it and the small entry points do not.

## 5. Storage and sync

| Danger | What protects |
| --- | --- |
| Two writers | A save names the version it started from. A conflict returns the other version |
| A save that is sent twice | A `saveId`, so that it is applied once |
| A store that changes or cuts the data | `verifiedDocumentStore` compares hashes |
| A crash before a save | The [journal](stores.md) |
| A document from a newer version | Opens read-only |
| Edits at the same moment | Merged by the sync adapter. For one attribute the last write wins |

## 6. Text

Text is never normalized to another Unicode form. Joiners, direction marks, no-break spaces and tabs stay. A NUL character or half a surrogate pair cannot be stored safely, so it is removed at load and reported.

## 7. Tests

Random documents with every feature go through each L1 format and must come back the same. For L2 formats the test compares the documents and checks that the report lists exactly the differences. Other tests edit the Markdown at random, damage the sidecar, and break the store on purpose. The rows are under `EC-LSS` in [`edge-cases.md`](edge-cases.md).
