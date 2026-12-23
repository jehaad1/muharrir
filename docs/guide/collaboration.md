# Working together

Several people can write in one document at the same time. They see each other's carets, and undo only takes back your own changes.

<!-- demo: collab -->

There are two ways to connect. Use Yjs if you have a Yjs server or want to work offline for long. Use steps if your own backend can keep an ordered list of changes.

## With Yjs

Install `yjs` in the version that `@muharrir/collab` depends on, and the package that connects to your server. Two copies of Yjs in one app do not work together, and `npm ls yjs` shows whether you have them.

<!-- host:
import type { ConvexSyncOptions, YProviderLike } from "@muharrir/collab";
import type { JSONObject, KeyValueStore, OtTransport, UserRef } from "@muharrir/core";
import type * as YDoc from "yjs";
declare const ydoc: YDoc.Doc;
declare const provider: YProviderLike;
declare const me: UserRef;
declare const createdHere: boolean;
declare const template: JSONObject;
declare const transport: OtTransport;
declare const api: ConvexSyncOptions["api"];
declare const store: KeyValueStore;
declare const docId: string;
-->
```tsx
import { yjsSync } from "@muharrir/collab";
import { Editor, SyncStatusIndicator } from "@muharrir/react";
import * as Y from "yjs";

const doc = new Y.Doc();
const sync = yjsSync({ doc, provider, user: me });

export const Page = () => (
  <Editor preset="blocks" sync={sync}>
    <SyncStatusIndicator />
  </Editor>
);
```

`provider` is the connection from your Yjs library, such as y-websocket or Hocuspocus. `user` has an `id`, a `name` and, if you like, a `color` for the caret.

One adapter serves one editor. Make a new one for each document.

### Start a new document

Do not pass `content` together with `sync`. If two people open an empty document, both would add the text. Let the person who made the document fill it:

```ts
import { yjsSync } from "@muharrir/collab";

const sync = yjsSync({
  doc: ydoc,
  provider,
  user: me,
  seed: { creator: createdHere, content: () => template },
});
```

### Work offline

```ts
import { yjsStorePersistence, yjsSync } from "@muharrir/collab";

const sync = yjsSync({
  doc: ydoc,
  provider,
  user: me,
  persistence: yjsStorePersistence(store, `doc:${docId}`),
});
```

`store` is a key-value store such as `indexedDbKeyValue({ name: "my-app" })`. Changes made offline are sent when the connection is back.

## With your own server

`openOtSync` sends small steps. Your server puts them in order and passes them on:

```ts
import { createEditor, openOtSync } from "@muharrir/core";

const sync = await openOtSync({ transport, user: me });
const editor = createEditor({ preset: "blocks", sync, content: sync.initial });
```

Here `content: sync.initial` is right, because it came from the server.

For Convex there is a ready-made transport. You pass it your functions:

```ts
import { convexSync } from "@muharrir/collab";

const sync = await convexSync({ api, schema: { preset: "blocks" }, user: me });
```

It is tested against a model of the backend. It has not been run against a live Convex deployment.

## Show the connection

`<SyncStatusIndicator>` shows whether the changes have reached the server. For your own display, `useSyncStatus` returns `idle`, `connecting`, `synced`, `syncing`, `offline` or `error`.

If the server refuses a person, the editor becomes read only and keeps the unsent text, so it can be copied.

## What to know

- Live editing keeps the changes itself. The `journal` option is off while `sync` is set.
- The server decides who may read and write, for each connection. See [Security](security.md).
- Everyone should have the same features turned on. A person whose version is older than the others' becomes read only.
- Save a copy of the document as JSON from time to time, for search, exports and [versions](versions.md).

[Comments](comments.md) work with and without live editing.
