# Saving and recovery

`onChange` hands you the document after each pause in typing. The rest of this page adds what a real app needs: retries, recovery after a crash, and more than one tab.

## The smallest save

<!-- host:
import type { DocumentStore, MuharrirEditor, Uploader } from "@muharrir/core";
import type { JSONObject } from "@muharrir/core";
declare const doc: JSONObject;
declare const docId: string;
declare const save: (doc: JSONObject) => Promise<void>;
declare const editor: MuharrirEditor;
declare const uploader: Uploader;
declare const remoteStore: DocumentStore;
declare const showConflicts: (conflicts: readonly unknown[]) => void;
-->
```tsx
import { Editor } from "@muharrir/react";

<Editor content={doc} change={{ idleMs: 800 }} onChange={(change) => void save(change.getJSON())} />;
```

`idleMs` is the pause before `onChange` runs. `maxWaitMs` is the longest wait while someone keeps typing. The defaults are 400 ms and 5 seconds.

## Retry, and save before the page closes

A save queue keeps the latest document, sends one request at a time and tries again when the network fails:

```tsx
import { createSaveQueue, flushOnPageHide, type JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useEffect, useMemo } from "react";

export function Page({ id, initial }: { id: string; initial: JSONObject }) {
  const queue = useMemo(
    () =>
      createSaveQueue<JSONObject>({
        save: async (next, { saveId, signal }) => {
          const res = await fetch(`/api/docs/${id}`, {
            method: "PUT",
            headers: { "content-type": "application/json", "idempotency-key": saveId },
            body: JSON.stringify(next),
            signal,
          });
          if (!res.ok) throw new Error(`Save failed: ${res.status}`);
        },
      }),
    [id],
  );
  useEffect(() => flushOnPageHide(queue, window, document), [queue]);
  return (
    <Editor
      documentKey={id}
      content={initial}
      onChange={(change) => queue.push(change.getJSON(), change.version)}
    />
  );
}
```

- A `save` that throws is tried again, with a longer wait each time.
- `saveId` stays the same when one save is retried. Your server can use it to ignore the second copy.
- `queue.status` is `idle`, `saving`, `saved`, `error`, `offline` or `conflict`. Show it to people.
- When someone else saved first, return `{ conflict: theirDocument }`. The queue stops until you call `resolveConflict()`.

## Recover after a crash

The journal keeps unsaved work in the browser. When the page opens again, the editor offers to restore it:

```tsx
import { indexedDbKeyValue } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const store = indexedDbKeyValue({ name: "my-app" });

export const Page = () => (
  <Editor content={doc} journal={{ store, docId }} onChange={(change) => void save(change.getJSON())} />
);
```

Call `editor.markSaved(version)` when your server has a version, so the editor knows what is still unsaved. `editor.dirty` tells you the same.

The journal is off while live editing is on, because the sync layer keeps the changes. The text is stored on the device as it is. On a shared computer, wrap the store with `encrypted`, or leave the journal off.

## When the server has a newer version

If the document changed elsewhere while someone is typing, merge the two block by block:

```ts
import { reconcileRemote } from "@muharrir/core";

const loaded = await remoteStore.load(docId);
let base = loaded?.json;
remoteStore.subscribe?.(docId, (remote) => {
  if (base) {
    const result = reconcileRemote(editor, base, remote.json);
    if (result.conflicts.length > 0) showConflicts(result.conflicts);
  }
  base = remote.json;
});
```

`base` is the version both sides started from. A clean merge is one undo step. When both sides changed the same block, nothing is applied, and `conflicts` has the two versions.

For people who often write in the same document at the same time, use [live editing](collaboration.md) instead.

## Several tabs and very large documents

These wrappers add one thing each to a document store of yours:

```ts
import {
  chunkedDocumentStore,
  createWriterElection,
  leaderDocumentStore,
  verifiedDocumentStore,
} from "@muharrir/core";

const name = `my-app:writer:${docId}`;
const store = verifiedDocumentStore(
  leaderDocumentStore(
    chunkedDocumentStore(remoteStore, { maxChunkChars: 800_000 }),
    createWriterElection({ name }),
    { name },
  ),
);
```

- `chunkedDocumentStore` splits a document that is too large for one record of your database.
- `leaderDocumentStore` lets one tab write. The other tabs send their saves to it, and another tab takes over when it closes.
- `verifiedDocumentStore` compares a hash after each save, so a damaged save is an error and not a surprise later.

A `DocumentStore` has `load` and `save`, and may have `subscribe`. `memoryDocumentStore()` is one to try things with.

## Uploads that survive a reload

```tsx
import { indexedDbBlobStore } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const files = indexedDbBlobStore({ name: `uploads:${docId}` });

export const Page = () => <Editor uploader={uploader} uploads={{ persist: { store: files } }} />;
```

An upload that was running when the page closed starts again. A file over 25 MB is not kept, and its place in the document asks for the file again.

## Next

- [Version history](versions.md)
- [Drafts and nested editors](../recipes/drafts-and-nested.md) for reply boxes that remember their text
- [Security](security.md) for what the server checks on each save
