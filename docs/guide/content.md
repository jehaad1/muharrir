# Content: load, read, change

A document is plain JSON. This page shows how to open one, read it in other formats and change it from code.

<!-- demo: blocks -->

## The format

Store the JSON as it is. It carries a `schemaVersion`, so an old document opens in a newer editor. The `build` helpers make one in code:

<!-- host:
import type { JSONObject, MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const nextDoc: JSONObject;
declare const markdown: string;
-->
```ts
import { build } from "@muharrir/core";

const doc = build.doc(
  build.h(1, build.text("Plan")),
  build.p(build.text("Ship it "), build.text("today", build.mark("bold"))),
);
```

Loading checks every document. Unknown or unsafe parts are removed, and `onLoadIssues` tells you what changed.

## Read

```ts
editor.getJSON();
editor.getHTML();
editor.getText();
const { output, report } = editor.getMarkdown();
```

Markdown cannot hold everything. `report` lists what was lost, so nothing goes missing in silence.

These calls walk the whole document. Call them when someone saves or exports, not on every key. In `onChange` the same getters are on the change itself, and there `change.getMarkdown()` returns the text only.

## Replace the document

```ts
editor.setContent(nextDoc);                                   // a new document: undo history is cleared
editor.setContent(nextDoc, { keepHistory: true });            // the same document: people can undo it
editor.setContent("# Title", { contentType: "markdown" });
```

`setContent` checks what you give it, as at load. It does not call `onChange` unless you pass `emit: true`.

## Change blocks

Every block has an id that stays the same. Use ids, not positions:

```ts
const first = editor.blocks.list()[0];
if (first) editor.blocks.update(first.id, { attrs: { textAlign: "center" } });
editor.blocks.insert({ type: "paragraph", text: "The end" }, { endOf: "doc" });
```

`blocks` can also `move`, `duplicate`, `remove`, `sort` and `turnInto`. Each call is one undo step.

## Change the selection

Commands do what the toolbar does:

```ts
editor.commands.toggleBold();
editor.commands.toggleHeading({ level: 2 });
if (editor.can().undo()) editor.commands.undo();
```

A command returns `false` when it could not run, for example in a read-only editor.

## Follow changes

```ts
const stop = editor.on("change", (change) => console.log(change.source, change.version));
stop();
```

`change.source` tells you where a change came from, so you can skip the ones that arrived from other people.

## Convert on a server

The content engine has the same rules as the editor and runs in plain Node:

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
const { json } = engine.load(markdown, "markdown");
const html = engine.toHTML(json);
```

Reading HTML is the one case that needs a DOM. In Node, pass a `document` from jsdom, as in [Moving to Muharrir](migrate.md).

## Next

- [Saving and recovery](saving.md)
- [Import and export](import-export.md) for Word, Excel and CSV
- [Security](security.md) for what your server must check
