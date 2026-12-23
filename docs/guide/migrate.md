# Moving to Muharrir

Bring the documents you already have. Muharrir reads BlockNote blocks, TipTap JSON, HTML and Markdown, and it tells you what it could not keep.

Convert a copy first. Read the issues before you save anything over the original.

## From BlockNote

`importBlockNote` turns stored BlockNote blocks into a Muharrir document. You pass it in, because most apps do not need it in their bundle:

<!-- host: declare const blocks: readonly unknown[]; -->
```tsx
import { importBlockNote } from "@muharrir/core";
import { Editor } from "@muharrir/react";

<Editor
  content={blocks}
  contentType="blocknote"
  importers={{ blocknote: importBlockNote }}
  onLoadIssues={(issues) => console.table(issues)}
/>;
```

## From TipTap or ProseMirror

The format is TipTap JSON, so most documents open as they are. Pass the JSON as `content`.

A node that Muharrir does not know is reported in `onLoadIssues`. If it is one of your own, write a feature that adds a node with the same name. See [Your own block](custom-block.md).

## From HTML or Markdown

```tsx
import { Editor } from "@muharrir/react";

<Editor content="# Notes" contentType="markdown" />;
```

`contentType` is `html`, `markdown`, `text` or `json`. The default is `json`.

## Convert everything at once

For a whole table of documents, use the content engine in a script:

<!-- host:
declare const rows: readonly { id: string; html: string }[];
declare const store: (id: string, json: object) => Promise<void>;
declare const window: { document: Document };
-->
```ts
import { createContentEngine } from "@muharrir/core";

// In Node: const { window } = new JSDOM(""); from the package jsdom
const engine = createContentEngine({ preset: "blocks", document: window.document });
for (const row of rows) {
  const { json, issues } = engine.load(row.html, "html");
  if (issues.length > 0) console.warn(row.id, issues);
  await store(row.id, json);
}
```

Only HTML needs a `document`. JSON, Markdown and text load in plain Node.

## Between versions of Muharrir

A document stores its `schemaVersion`. An older one is updated when it opens. A document from a newer version opens read only, so an old app cannot damage it. The `allowNewer` option changes that.
