# Comments

People can select text, start a thread and answer each other. The document keeps only a mark with the id of the thread. The text of the comments lives in your store.

<!-- demo: comments -->

## Add comments

```tsx
import { createMemoryCommentStore } from "@muharrir/core";
import { CommentsPanel, Editor } from "@muharrir/react";

const me = { id: "ada", name: "Ada" };
const comments = createMemoryCommentStore({ user: me });

export const Page = () => (
  <Editor preset="blocks" user={me} comments={comments}>
    <CommentsPanel users={(id) => (id === me.id ? me : undefined)} />
  </Editor>
);
```

Select text and press `Mod+Alt+M`, or use the button in the toolbar. The memory store is for trying it out and is empty after a reload.

`users` turns the id of an author into a name and a picture. Without it the panel shows the id.

The panel has three lists: open threads, resolved ones, and those whose text was deleted. A deleted text does not delete the conversation.

## Your own store

A store keeps the threads and tells the editor when they change:

<!-- host:
import type { Comment } from "@muharrir/core";
import type { Thread } from "@muharrir/core";
declare const http: { post<T>(path: string, body?: unknown): Promise<T>; patch<T>(path: string, body?: unknown): Promise<T>; del(path: string): Promise<void> };
declare const onThreads: (docId: string, listener: (threads: readonly Thread[]) => void) => void;
declare const role: "reader" | "writer";
-->
```ts
import { type CommentStore, createStore, type Thread } from "@muharrir/core";

export function commentsOf(docId: string): CommentStore {
  const threads = createStore<readonly Thread[]>([]);
  const path = `/api/docs/${docId}/threads`;
  onThreads(docId, (next) => threads.set(next));
  return {
    threads,
    create: (input) => http.post<Thread>(path, input),
    reply: (threadId, body) => http.post<Comment>(`${path}/${threadId}`, { body }),
    edit: (threadId, id, body) => http.patch(`${path}/${threadId}/${id}`, { body }),
    delete: (threadId, id) => http.del(id ? `${path}/${threadId}/${id}` : `${path}/${threadId}`),
    resolve: (threadId, resolved) => http.patch(`${path}/${threadId}`, { resolved }),
    can: (action) => role === "writer" || action === "create" || action === "reply",
  };
}
```

`onThreads` stands for whatever your backend uses to send changes: a socket, a live query or a timer.

- Call `threads.set` with a new list after every change, also after your own.
- The mark is added when `create` has finished. If it fails, nothing is left in the text.
- The body of a comment is a small document. Show it with `<Content preset="comment">`.
- `can` hides buttons. Your server must check the same rights again.

## Comment without editing

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" mode="commentOnly" />;
```

People can read, select and comment, and cannot change the text. The mark of a new thread is still a change to the document, so your server must accept that change from a person who may only comment, and nothing else.

## From code

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
editor.on("commentClick", (event) => console.log(event));
console.log(editor.comments.orphans());
```

`editor.comments` can also create a thread on the selection, find where a thread is and take its mark away.

## Copying and exporting

Threads do not travel with copied text, and exports leave the marks out. Adding or resolving a comment is not part of undo.
