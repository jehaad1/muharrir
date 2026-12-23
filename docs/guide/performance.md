# Performance

Most apps need two habits: show text without an editor where nobody is typing, and use a small editor for small jobs. This page has both, and what to do with very long documents.

## Many texts on one page

An editor costs far more than text. In our measurements 1,000 editors took about 1.2 seconds and 24 MB, and 1,000 `<Content>` took about 70 ms and 0.8 MB. For feeds, chats and lists use `<Content>`:

<!-- host:
import type { JSONObject, KeyValueStore } from "@muharrir/core";
declare const doc: JSONObject;
declare const rows: readonly { id: string; json: JSONObject }[];
declare const save: (id: string, json: JSONObject) => void;
declare const send: (json: JSONObject) => void;
declare const store: KeyValueStore;
declare const docId: string;
-->
```tsx
import { Content } from "@muharrir/react/ssr";

export const Feed = () => rows.map((row) => <Content key={row.id} content={row.json} />);
```

If people can edit each one, use `LazyEditor`. It looks the same as `<Content>` and becomes an editor when someone clicks or types:

```tsx
import { LazyEditor } from "@muharrir/react";

export const Notes = () =>
  rows.map((row) => (
    <LazyEditor key={row.id} label="Note" content={row.json} onCommit={(json) => save(row.id, json)} />
  ));
```

`onCommit` runs once when the person leaves, and only if something changed. The key that opened the editor is typed into it.

## Ship less code

`<Editor>` from `@muharrir/react` carries every feature, about 355 KB with gzip, React included. The small editors are about 275 KB, because they leave out tables, media and databases:

```tsx
import { CommentEditor } from "@muharrir/react/profiles";

export const Reply = () => <CommentEditor placeholder="Write a reply" />;
```

There are `InlineEditor`, `MiniEditor`, `ChatEditor`, `CommentEditor`, `ArticleEditor` and `ChatComposer`. The documents are the same, so a comment opens in the full editor later.

If a page has a full editor and a comment box, use the full import for both. A second one would only add code.

### What the small editors leave out

They know English only and have no extra services. Ask for what you need:

```tsx
import { journalService, LOCALES, searchService } from "@muharrir/core";
import { ArticleEditor } from "@muharrir/react/profiles";

const services = { search: searchService, journal: journalService };

export const Page = () => (
  <ArticleEditor locale={LOCALES.ar} services={services} journal={{ store, docId }} />
);
```

| Service | What it does |
| --- | --- |
| `searchService` | Find and replace |
| `journalService` | Recovery after a crash |
| `agentService` | `editor.agent` |
| `sortService` | `blocks.sort` |

### Your own mix

`@muharrir/react/lean` has the same editor with no features inside. You pass the ones you want:

```tsx
import { builtinFeatureList } from "@muharrir/core";
import { comment } from "@muharrir/core/profiles";
import { Editor } from "@muharrir/react/lean";

const table = builtinFeatureList.filter((feature) => feature.id === "table");
const catalogue = [...comment.catalogue, ...table];

export const Page = () => <Editor {...comment} catalogue={catalogue} features={{ table: true }} />;
```

`builtinFeatureList` brings every feature into the bundle, so this example shows the shape and saves nothing. For a real saving, take features from the ready-made profiles in `@muharrir/core/profiles` or write your own.

## Keep renders cheap

- Read the document in `onChange`, not on every key. `getJSON`, `getHTML` and `getMarkdown` walk the whole document.
- Keep `features`, `ui`, `toolbar` and `extend` outside the component, or memoize them.
- To show something from the editor, use a selector. The component renders again only when the answer changes:

```tsx
import { useEditor, useEditorState } from "@muharrir/react";

export function Words() {
  const words = useEditorState(useEditor(), (editor) => editor.stats().words);
  return <span>{words}</span>;
}
```

- Do not store the document in React state on each change. The editor already has it.

## Long documents

Typing stays quick up to a few thousand blocks. Beyond that the browser needs longer to lay out the page, and typing slows down. In our tests with 5,000 blocks a key reached the screen in about 70 ms, and with 20,000 blocks in about half a second. The machine drew without a graphics card, so yours is likely faster.

For very long texts:

- Split the document into chapters or pages, and open one at a time.
- Turn off what you do not need, such as the status bar.
- Set limits, so that one paste cannot fill the page:

```tsx
import { Editor } from "@muharrir/react";

<Editor limits={{ maxBlocks: 10_000, maxCharacters: 500_000 }} />;
```

## Measure your own

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
const { readyMs, blocks, lastTransactionMs } = editor.diagnostics.metrics();
```

The editor also writes marks that start with `muharrir:` to the browser's timeline. See [Observability](../recipes/observability.md).
