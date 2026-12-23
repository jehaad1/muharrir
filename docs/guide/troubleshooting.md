# Troubleshooting

Find what you see, and what to do about it.

## The editor has no styles

Import `@muharrir/styles/muharrir.css` once. If lists and headings look flat, a CSS reset is winning. Import `muharrir.flat.css` after the reset. See [Living with host CSS](../recipes/host-css.md).

## The document does not change when I change `content`

`content` is read when the editor is created. Change `documentKey` to open another document, or call `editor.setContent`.

## Typing is slow or the editor resets while I type

Do not feed the value from `onChange` back into `content`, and do not change `documentKey` on every render. Keep feature options, menus and toolbars in constants outside the component. See [Performance](performance.md).

## Next.js says hooks need a client component

Put `"use client"` at the top of the file with `<Editor>`. In a server component use `Content` from `@muharrir/react/ssr`.

## A feature, a language or find and replace is missing

You are using a small editor from `/profiles` or `/lean`. They carry only what they need. Add the feature, the language or the service, or use `<Editor>` from `@muharrir/react`. See [Performance](performance.md).

## Part of a document disappeared when it loaded

The editor does not have the feature that part needs, or the content was not safe. `onLoadIssues` names each one:

```tsx
import { Editor } from "@muharrir/react";

<Editor onLoadIssues={(issues) => console.table(issues)} />;
```

## The document opens read only

A newer version of Muharrir wrote it. Update the packages. If a sync server refused the person, the editor also becomes read only and says so.

## A menu opens in the wrong place

A parent with `transform`, `zoom` or `filter` changes how positions work. The editor finds most of them and moves its menus out. If one is left, remove the property from the parent, or put the editor outside it.

## A shortcut does not work

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
console.log(editor.diagnostics.explainKey({ key: "k", metaKey: true }));
```

It names each rule that looked at the key and the one that took it. The browser keeps some keys for itself. See [Keyboard](keyboard.md).

## Files cannot be dropped or pasted

There is no uploader. See [Media, uploads and embeds](media.md).

## Something else is wrong

`editor.diagnostics.diagnose()` describes the state of the editor. `editor.diagnostics.exportLog()` returns the last events without any text, so it is safe to attach to a bug report. See [Observability](../recipes/observability.md).
