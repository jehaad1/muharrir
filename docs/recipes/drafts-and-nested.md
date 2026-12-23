# Drafts and nested editors

Three hooks for editors that are not the main document: a reply box that remembers what you typed, an editor in a dialog, and an editor inside a card or a block.

<!-- host:
import type { JSONObject } from "@muharrir/core";
import type { KeyValueStore } from "@muharrir/core";
import type { NestedFrame } from "@muharrir/react";
declare const threadId: string;
declare const id: string;
declare const drafts: KeyValueStore;
declare const send: (json: JSONObject) => Promise<void>;
declare const EMPTY: JSONObject;
declare const card: { json: JSONObject };
declare const save: (json: JSONObject) => void;
declare const moveFocus: () => void;
declare const TitleBarFrame: NestedFrame;
declare const db: { get(id: string): Promise<{ doc: JSONObject; title?: string } | null>; put(id: string, doc: JSONObject, title?: string | null): Promise<void>; watch(id: string, cb: (value: { doc: JSONObject; title?: string }) => void): () => void };
-->

## Three hooks

```tsx
import { EditorContent, NestedEditorView, useDraft, useNestedEditor, useScratchEditor } from "@muharrir/react";

// 1. A reply box that survives a reload (draft per thread; emptying it deletes the draft)
const editor = useScratchEditor({ preset: "comment", draft: { key: `reply:${threadId}`, store: drafts } });
<EditorContent editor={editor} />;
await send(editor.getJSON());
editor.setContent(EMPTY, { emit: true });          // `emit` makes this a change, and an empty change deletes the draft

// 2. Only a draft (bring your own editor)
const draft = useDraft({ key: `note:${id}`, store: drafts });   // draft.restored, draft.save(json), await draft.clear()

// 3. An editor nested in a card: static until it nears the viewport, then live
const nested = useNestedEditor({ preset: "comment", value: card.json, onChange: save, lazy: "visible", onExit: moveFocus });
<NestedEditorView nested={nested} label="Card note" />;
```

`useScratchEditor` makes an editor that lives as long as the component. With `draft` it restores the last text and saves each change. Without a `store` the draft is lost on reload, so pass `indexedDbKeyValue` or `webStorageKeyValue`.

`useDraft` is the draft alone. It writes after a pause, when the key changes and when the component goes away. If the store fails, `draft.status` becomes `failed` and nothing else happens.

`useNestedEditor` shows the text until it is needed. `lazy` is `visible`, `intent` or `eager`. `visible` starts the editor when it comes near the screen, `intent` waits for a click or `Enter`, and `eager` starts at once.

When the caret leaves a nested editor, `onExit` tells you how: `before`, `after` or `escape`. Move the focus there. The hook does not know what stands next to it.

A `setContent` without `emit: true` is not a change, so it does not touch the draft.

## Blocks with an editor inside

```tsx
import { defineNestedEditorBlock, type NestedDocumentStore, ok } from "@muharrir/core";
import { Editor } from "@muharrir/react";

// The inner document is stored in the block
const noteCard = defineNestedEditorBlock({ id: "noteCard", storage: { kind: "attr" }, editor: { preset: "comment" }, label: "Note card" });
// Only an id is stored. The document lives in your store, and several pages can show it
const synced = defineNestedEditorBlock({ id: "syncedBlock", storage: { kind: "reference" }, editor: { preset: "blocks" }, onMissing: "placeholder", maxDepth: 3 });

const store: NestedDocumentStore = {          // `subscribe` is optional
  load: async (id) => ok(await db.get(id)),    // a missing document is ok(null)
  save: async (id, { doc, title }) => ok(await db.put(id, doc, title)),
  subscribe: (id, cb) => db.watch(id, cb),
};
<Editor preset="blocks" extend={[noteCard, synced]} nestedStore={store} nestedFrames={{ syncedBlock: TitleBarFrame }} />
```

Insert one with `editor.commands.insertBlock("syncedBlock", { docId })`, or add a row to the `/` menu. [Your own block](../guide/custom-block.md) shows how.

- `maxDepth` is how deep the block may hold itself. The default is 2 and the most is 4.
- A document that would show itself inside itself shows "Circular reference" instead.
- `onMissing` decides what a missing document looks like: a `placeholder`, or an `empty` editor that creates it with the first change.
- Changes are saved after a short pause, and when the person leaves the block. A failed save keeps the text and tells the person.

Check your store with `nestedStoreContract` from `@muharrir/testing`.

### Let people pick the document

Give the store a `list({ search, limit })` that returns `{ id, title }[]`. A block without a document then shows a search box, and offers to create a new one.

### Undo

Undo inside a nested editor takes back only what was typed there. With `history: "proxy"` the outer editor can undo it too, one pause at a time. This works for blocks that store their document, and not together with live editing.

### How many stay open

`nestedMaxLive` is the number of nested editors that stay live. The default is 24, and `0` means no limit. Above it, the one that was idle the longest goes back to text. An editor with focus or unsaved text is never closed.

## Not there yet

Find and replace does not reach documents behind a reference.
