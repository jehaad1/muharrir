# Getting started

Muharrir is a rich text editor for React. The same editor can be a small comment box, a page of blocks or a long document, and the data has one format in all of them.

<!-- demo: blocks -->

## Install

You need three packages: `@muharrir/core`, `@muharrir/react` and `@muharrir/styles`. They work with React 18.3 and 19. [Installing](../../INSTALL.md) shows how to add them to your app.

## Your first editor

```tsx
"use client";
import "@muharrir/styles/muharrir.css";
import type { JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";

export function Page({ initial, save }: { initial?: JSONObject; save(doc: JSONObject): void }) {
  return (
    <Editor
      preset="blocks"
      {...(initial ? { content: initial } : {})}
      onChange={(change) => save(change.getJSON())}
    />
  );
}
```

- `content` is read once, when the editor is created. To open another document, change `documentKey`.
- `onChange` waits for a pause in typing. Ask it for JSON, HTML, Markdown or text. Nothing is converted until you ask.
- Import the stylesheet once in your app.

Type `/` to insert a block, and select text to format it.

## Pick a preset

A preset is a set of features that fit one job.

| Preset | Good for | What it has |
| --- | --- | --- |
| `inline` | Titles, names | One line with marks and links |
| `mini` | Short notes | Marks and links |
| `chat` | Message boxes | Adds quotes, lists, code, mentions, emoji |
| `comment` | Comments | Adds task lists and highlight |
| `article` | Long writing | Adds headings, callouts, equations, images, embeds |
| `blocks` | Pages of blocks | Adds tables, toggles, columns, files, comments, page breaks |
| `document` | Word-style documents | `blocks` without toggles and columns, plus font and size |

You can add or remove single features in any preset. [Databases](databases.md), for example, are off until you ask for them. See [Features](features.md).

A document made in one preset opens in a bigger one without a migration. A comment can become a page later.

## Show a document without an editor

Lists, feeds and published pages should not mount editors. Use `<Content>`:

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const doc: JSONObject;
-->
```tsx
import { Content } from "@muharrir/react/ssr";

export const Published = () => <Content content={doc} />;
```

It works in React Server Components and sends no editor code to the browser. See [Server rendering](ssr.md).

## Use a small editor for small jobs

`<Editor>` from `@muharrir/react` can do everything, so it carries everything. For a comment box, import a ready-made small one:

```tsx
import { CommentEditor } from "@muharrir/react/profiles";

export const Reply = () => <CommentEditor placeholder="Write a reply" />;
```

[Performance](performance.md) explains the sizes and how to make your own mix.

## Next

- [Next.js, Vite and other setups](frameworks.md)
- [Content: load, read, change](content.md)
- [Saving and recovery](saving.md)
- [Styling](styling.md)
- [Toolbar and menus](toolbar.md)
