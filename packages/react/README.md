# @muharrir/react

The editor of Muharrir (محرّر) as React components: the text, the toolbars, the menus and the hooks. It works with React 18.3 and 19, in Next.js and in Vite.

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const json: JSONObject;
declare const save: (json: JSONObject) => void;
-->
```tsx
"use client";
import "@muharrir/styles/muharrir.css";
import { Editor } from "@muharrir/react";

<Editor
  preset="blocks"                 // inline | mini | chat | comment | article | blocks | document | none
  locale="ar"                     // or "en"; each block finds its own direction
  theme="system"                  // light | dark | system
  content={json}
  onChange={(change) => save(change.getJSON())}
/>;
```

## Entries

| Import | For |
| --- | --- |
| `@muharrir/react` | The full editor: every feature, English and Arabic, all services |
| `@muharrir/react/profiles` | Small editors: `CommentEditor`, `ChatEditor`, `MiniEditor`, `InlineEditor`, `ArticleEditor`, `ChatComposer` |
| `@muharrir/react/lean` | The same components with no features inside. You pass the `catalogue` |
| `@muharrir/react/ssr` | `Content` for server components |

## Components and hooks to know

- `<Editor>` is the whole editor. [All props](../../docs/generated/reference/editor-props.md) lists what it takes.
- `<Content>` shows a stored document without an editor. Use it in lists, feeds and published pages.
- `<LazyEditor>` shows the text and becomes an editor when someone clicks or types.
- `<CommentsPanel>` and `<VersionHistory>` go inside `<Editor>`.
- `EditorProvider`, `EditorContent` and `Toolbar` are the parts for a layout of your own.
- `useEditorState` reads something from the editor and renders again only when it changes.

[Installing](../../INSTALL.md) shows how to add the packages to your app. Start with [Getting started](../../docs/guide/start.md), then [Toolbar and menus](../../docs/guide/toolbar.md).
