# Chat and comment boxes

A message box needs its own rules: Enter sends, a failed message is kept, and a draft is there when you come back. `ChatComposer` has them built in.

<!-- demo: chat -->

## A message box

<!-- host:
import type { ChatMessage, KeyValueStore, Uploader } from "@muharrir/core";
import type { JSONObject } from "@muharrir/core";
declare const id: string;
declare const send: (id: string, message: ChatMessage) => Promise<void>;
declare const uploader: Uploader;
declare const setTyping: (typing: boolean) => void;
declare const messages: readonly { id: string; json: JSONObject }[];
declare const rows: readonly { id: string; json: JSONObject }[];
declare const save: (id: string, json: JSONObject) => void;
declare const drafts: KeyValueStore;
-->
```tsx
import { ChatComposer } from "@muharrir/react/profiles";

export const Box = () => (
  <ChatComposer placeholder="Write a message" onSubmit={(message) => send(id, message)} />
);
```

When `onSubmit` resolves, the box is cleared. When it rejects, the text stays and the person can try again.

A message has `json` to store, `text` and `markdown` for search and notifications, the `mentions` and `attachments`, and an `idempotencyKey`. The key stays the same when one message is sent again, so your server can ignore the second copy.

## Show the messages

Do not mount an editor for each message. Use `<Content>`:

```tsx
import { Content } from "@muharrir/react/ssr";

export const Messages = () => (
  <ul>
    {messages.map((message) => (
      <li key={message.id}>
        <Content preset="chat" content={message.json} />
      </li>
    ))}
  </ul>
);
```

## Drafts, files and limits

```tsx
import { indexedDbKeyValue } from "@muharrir/core";
import { ChatComposer } from "@muharrir/react/profiles";

const store = indexedDbKeyValue({ name: "drafts" });

export const Box = () => (
  <ChatComposer
    draft={{ key: `conversation:${id}`, store }}
    uploader={uploader}
    limits={{ characters: 4000, attachments: 5 }}
    onTypingChange={setTyping}
    onSubmit={(message) => send(id, message)}
  />
);
```

- `draft` keeps the text for each conversation and removes it once it is sent.
- `uploader` adds a button for files. See [Media, uploads and embeds](media.md).
- `limits` shows a counter and stops a message that is too long.
- `onTypingChange` tells you that someone is typing, and never what.

`Enter` sends and `Shift+Enter` makes a new line. On a touch screen `Enter` makes a new line and the button sends. `submitOn` changes this. In a list or a code block `Enter` keeps its usual job, and `Mod+Enter` always sends.

## Send later when there is no connection

`useOutbox` keeps messages on the device and sends them in order when the network is back:

```tsx
import { indexedDbKeyValue } from "@muharrir/core";
import { browserConnectivity, ChatComposer, useOutbox } from "@muharrir/react";

const store = indexedDbKeyValue({ name: "outbox" });

export function Conversation() {
  const outbox = useOutbox({
    store,
    key: `conversation:${id}`,
    send: (message) => send(id, message),
    connectivity: browserConnectivity(window),
    multiTab: true,
  });
  return (
    <>
      {outbox.items.map((item) => (
        <p key={item.id}>{item.status}</p>
      ))}
      <ChatComposer onSubmit={outbox.enqueue} />
    </>
  );
}
```

Each item is `queued`, `sending` or `failed`. A failed message holds back the ones after it, so their order stays right. Offer `outbox.retry(id)` and `outbox.discard(id)`. A message can reach your server twice after a crash, with the same `idempotencyKey`.

Upload files before you put a message in the outbox. It does not hold files.

## Edit a message

```tsx
import { ChatComposer } from "@muharrir/react/profiles";

export const Edit = ({ message, close }: { message: { id: string; json: JSONObject }; close(): void }) => (
  <ChatComposer
    mode="edit"
    initial={message.json}
    onCancel={close}
    onSubmit={(next) => send(message.id, next)}
  />
);
```

`Esc` cancels.

## A comment box

For a form field or a comment with task lists, use a small editor:

```tsx
import { CommentEditor } from "@muharrir/react/profiles";

export const Field = () => <CommentEditor placeholder="Add a note" ariaLabel="Note" />;
```

If there are many on a page, use `LazyEditor`. It shows the text and becomes an editor when someone clicks or types:

```tsx
import { LazyEditor } from "@muharrir/react";

export const Notes = () => (
  <>
    {rows.map((row) => (
      <LazyEditor
        key={row.id}
        label={`Note ${row.id}`}
        content={row.json}
        onCommit={(json) => save(row.id, json)}
      />
    ))}
  </>
);
```

## Your own look

`useChatComposer` gives you the editor, the send function and the state, without any interface. For reply boxes that are not chat, see [Drafts and nested editors](../recipes/drafts-and-nested.md).
