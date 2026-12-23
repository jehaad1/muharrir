# Version history

People can name a version, see what changed since then and go back to it. You bring a place to store versions. The panel does the rest.

<!-- demo: versions -->

## Add the panel

```tsx
import { createMemoryVersionStore } from "@muharrir/core";
import { Editor, VersionHistory } from "@muharrir/react";

const versions = createMemoryVersionStore();

export const Page = () => (
  <Editor preset="article">
    <VersionHistory store={versions} authorId="ada" />
  </Editor>
);
```

The memory store is for trying it out. It is empty after a reload.

- The list shows the newest version first.
- Choosing a version shows the blocks that were added, removed, moved or changed, with the changed words marked.
- Restoring saves the current text first as "Before restore", then goes back in one undo step. Nothing is lost.
- `users` turns an author id into a name.

## Store versions on your server

A version store has three functions, and `delete` if people may remove versions:

<!-- host:
declare const http: { get<T>(path: string): Promise<T>; post<T>(path: string, body: unknown): Promise<T> };
-->
```ts
import type { DocVersion, VersionStore } from "@muharrir/core";

export const versionsOf = (docId: string): VersionStore => ({
  list: () => http.get<DocVersion[]>(`/api/docs/${docId}/versions`),
  get: (id) => http.get<DocVersion | null>(`/api/docs/${docId}/versions/${id}`),
  save: (input) => http.post<DocVersion>(`/api/docs/${docId}/versions`, input),
});
```

The server sets the id, the time and the author. `docHash(json)` from `@muharrir/core` makes the `hash` of a version.

## Save a version from code

There is no timer inside. You decide when a version is worth keeping, for example once an hour or before an import:

<!-- host:
import type { MuharrirEditor, VersionStore } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const versions: VersionStore;
-->
```ts
import { restoreVersion, saveVersion } from "@muharrir/core";

const saved = await saveVersion(editor, versions, { label: "Before the import", authorId: "ada" });
await restoreVersion(editor, versions, saved.id);
```

## Compare two documents

`diffDocs` needs no editor, so it also works on a server:

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const before: JSONObject;
declare const after: JSONObject;
-->
```ts
import { diffDocs } from "@muharrir/core";

const diff = diffDocs(before, after);
console.log(diff);
```

The panel compares a version with the document as it is now. It does not compare two old versions, and it restores the whole document, not one block.
