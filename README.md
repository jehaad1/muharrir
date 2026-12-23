# Muharrir

[Website](https://muharrir-editor.vercel.app) | [Docs](https://muharrir-editor.vercel.app/docs/start/) | [Demos](https://muharrir-editor.vercel.app/demos/)

Muharrir is a rich text editor for React, in English and Arabic. One engine and one document format serve a comment box, a page of blocks and a long document.

*Muharrir* (محرّر) is Arabic for "editor". It is built on [TipTap](https://tiptap.dev) and [ProseMirror](https://prosemirror.net).

<a href="https://muharrir-editor.vercel.app">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/pictures/editor-dark.png">
    <img alt="The Muharrir editor with English and Arabic lines, a to-do list and a table" src="brand/pictures/editor-light.png" width="1180">
  </picture>
</a>

<br>

```tsx
"use client";
import "@muharrir/styles/muharrir.css";
import { build, type JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";

export function Notes({ initial, save }: { initial?: JSONObject; save(json: JSONObject): void }) {
  return (
    <Editor
      preset="blocks"
      content={initial ?? build.doc(build.p(build.text("Hello")))}
      onChange={(change) => save(change.getJSON())}
    />
  );
}
```

Other presets are `inline`, `mini`, `chat`, `comment`, `article` and `document`. They all read the same document.

## What is in the box

- **Writing**: headings, lists, tasks, quotes, code, callouts, toggles, columns, math, a table of contents, text color and size. A slash menu, a block handle with drag, a toolbar, a command palette and Markdown shortcuts.
- **Arabic and English**: each block finds its own direction. Menus, tables, search and keys work both ways. Both languages come with the package.
- **Tables**: drag to reorder, merge and split, sort, resize, paste from a spreadsheet.
- **Media**: images, video, audio, files, embeds and bookmarks. Uploads show progress, retry and resume. A file is judged by its bytes.
- **Search**: find and replace that knows Arabic letters and marks, with regular expressions.
- **Working together**: Yjs, or operational transform over Convex. Presence, comments and versions.
- **AI**: suggestions, a writing menu and an agent, through your own server. What an agent did is one undo step.
- **Databases**: table, board, list, gallery, calendar, timeline and chart, with relations and formulas.
- **Files**: Markdown, HTML, DOCX, CSV and XLSX. An import or export that cannot keep something reports it.
- **Safety**: everything that comes in is checked against the document's rules. A local journal brings work back after a crash.
- **Your way**: turn features off, add your own, restyle with CSS variables, replace any part of the UI.

## Packages

| Package | What it is |
| --- | --- |
| [`@muharrir/core`](packages/core) | The engine. Also runs in Node and in workers. |
| [`@muharrir/react`](packages/react) | `<Editor>`, static `<Content>`, hooks and the default UI |
| [`@muharrir/styles`](packages/styles) | CSS: variables, themes, content and UI |
| [`@muharrir/collab`](packages/collab) | Live editing with Yjs or Convex, presence |
| [`@muharrir/ai`](packages/ai) | Suggestions, writing menu, agent, server proxy |
| [`@muharrir/database`](packages/database) | The database block and its views |
| [`@muharrir/export`](packages/export) | DOCX, CSV and XLSX |
| [`@muharrir/expo`](packages/expo) | Bridge for Expo DOM components. Experimental. |
| [`@muharrir/testing`](packages/testing) | Fakes and contract tests for your adapters |

## Install

The packages are not on npm yet. Today you pack them from this repository and install the files in your app. [INSTALL.md](INSTALL.md) has the steps.

You need React 18.3 or 19. Next.js 14, 15 and 16 work with the App Router and the Pages Router. Vite works too.

## Size

JavaScript at first load, gzip, React included:

| Editor | Size |
| --- | --- |
| `blocks`, everything on | 356 KB |
| `comment`, `chat` from `@muharrir/react/profiles` | 278 KB |
| `mini` from `@muharrir/react/profiles` | 275 KB |
| Engine only, no React | 182 KB |

`npm run size` measures it.

## What was tested

Unit and property tests, browser tests in Chromium and WebKit, accessibility checks with axe, and an install from the packed files. Phones were tested in a browser that imitates them.

Not tested: real phones and tablets, live Convex, R2 or OpenRouter accounts, a screen reader used by a person. No native editor has reviewed the Arabic words, and no independent expert has reviewed the security.

## Documentation

- [The website](https://muharrir-editor.vercel.app/docs/start/), in English and Arabic, with running demos
- [Getting started](docs/guide/start.md)
- [How it compares](https://muharrir-editor.vercel.app/compare/) with BlockNote and TipTap
- [Recipes](docs/recipes/README.md): uploads, live editing, AI, databases, styling
- Reference: [props](docs/generated/reference/editor-props.md), [features](docs/generated/reference/features.md), [shortcuts](docs/generated/reference/shortcuts.md), [style variables](docs/generated/reference/tokens.md)
- [How it works inside](docs/internals/README.md)
- [Skill for coding agents](skills/muharrir/SKILL.md)
- [Changelog](CHANGELOG.md)

## Run this repository

Node 22.18 or newer, and npm.

```sh
npm ci
npm run build
npm run dev     # the playground, at http://localhost:5173
npm run check   # lint, types and unit tests
```

[CONTRIBUTING.md](CONTRIBUTING.md) says the rest. Report a security problem in private: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE), by Jehaad Aljohani. Other people's code: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
