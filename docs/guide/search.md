# Search

Find and replace works on the document, not on the page. It finds text inside closed toggles, in Arabic with or without diacritics, and it can be driven from code.

<!-- demo: search -->

## The find bar

`Mod+F` opens it while the caret is in the text. It has options for case, whole words and regular expressions, and it can replace one match or all of them. Replace all is one undo step.

The full editor has it. A small editor from `/profiles` needs the search service:

```tsx
import { searchService } from "@muharrir/core";
import { ArticleEditor } from "@muharrir/react/profiles";

const services = { search: searchService };

export const Page = () => <ArticleEditor services={services} />;
```

To leave `Mod+F` to the browser, pass `findShortcut="native"`.

## From code

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
const { total } = editor.search.setQuery({ term: "color", mode: "wholeWord" });
console.log(total);
editor.search.next();
editor.search.setReplacement({ text: "paint" });
const { replaced, skipped } = editor.search.replaceAll();
editor.search.clear();
```

- `mode` is `literal`, `wholeWord`, `wildcard` or `regex`.
- `caseSensitive` is off until you set it.
- `scope: { block: id }` looks in one block.
- `skipped` lists matches that could not be replaced, for example in a locked block.

A regular expression from a person cannot freeze the page. It runs on an engine that takes linear time, so it has no look-around and no back references.

## Arabic

Search ignores diacritics and joins forms of the same letter, so `احمد` finds `أَحْمَد`. For an exact search:

```ts
editor.search.setQuery({ term: "أحمد", ignoreDiacritics: false, arabicFolding: "off" });
```

## Link to a place

`#<block id>?hl=<word>` opens a document at a block and marks a word in it:

```ts
const { found } = editor.search.openLink(location.hash);
```

On a published page each heading carries its id, so `#<block id>` leads to a heading there without any script.

## Search across many documents

Store the plain text of each document next to it, and let your database search that:

```ts
const text = editor.getText();
```

On a server, `engine.toText(json)` gives the same text. See [Content](content.md).
