# Search and replace

## 1. Why our own

A useful search in this editor has to find `أحمد` for `احمد` and `café` for `cafe`, find a word that is half bold, know which text was matched when folding changes its length, put `$1` in a replacement, and replace ten thousand hits in one undo step. The extensions we tried did not do that.

## 2. How it works

### 2.1 Text of a block

Each text block becomes one string with a map from its characters to positions. Text and line breaks count. A mention or an equation is one placeholder character, and is searched only if you ask for it. After an edit only the changed blocks are read again. A test checks that the result is the same as a full search.

### 2.2 The query

| Option | Meaning |
| --- | --- |
| `mode` | `literal`, `wholeWord`, `wildcard` or `regex` |
| `caseSensitive` | Off by default |
| `ignoreDiacritics` | `cafe` finds `café` |
| `arabicFolding` | `off`, `standard` or `loose`. Standard ignores vowel marks and tatweel and treats the forms of alef as one. Loose also joins `ة` and `ه` |
| `scope` | The document, a range, a block or what is inside a block |
| `include` | Code blocks, and the text of mentions and other atoms |

Regular expressions run on an engine that always finishes in linear time. It is loaded when the first one is used. Look-around and back-references are not supported and give an error that says so. `unsafeNativeRegex` uses the browser's engine instead.

### 2.3 Hits

A hit never crosses a block and never cuts an emoji or a letter with its marks in half. Whole words come from `Intl.Segmenter`, so they work in Arabic and in languages without spaces. Empty hits are ignored.

## 3. Replace

- Before replacing, the text is searched again. A stale hit is never replaced.
- Replace all is one transaction and one undo step.
- The new text takes the marks of the first character that it replaces.
- Templates know `$1`, `$&`, `$<name>` and `$$`. An unknown group is an error before anything changes.
- `preserveCase` follows the case of the hit.
- What was skipped is reported with a reason: an atom, code, a limit or a locked block.

## 4. Highlights

Hits are decorations and never part of the document. Only the first 2,000 and the current one are drawn. The count and the navigation cover all of them.

## 5. The search bar

`Mod-F` opens it, and takes the selection as the query. Enter and Shift with Enter move, `Esc` closes it and leaves the hit selected. Moving to a hit inside a closed toggle opens the toggle and closes it again later. In a read-only editor there is no replace.

## 6. API

`editor.search` has `setQuery`, `setReplacement`, `results`, `current`, `next`, `prev`, `goTo`, `replaceCurrent`, `replaceAll` and `clear`. `available` is false in an editor without the search service.

`createSearchEngine` works without an editor. `toSearchText` folds text for an index on your server, with the same rules as the editor.

## 7. Tests

The rows are under `EC-FND` in [`edge-cases.md`](edge-cases.md).
