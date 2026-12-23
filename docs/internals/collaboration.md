# Collaboration

Live editing, cursors, comments and versions. The editor does not know a transport. It knows an adapter.

## 1. Which one

| | No sync | `yjsSync` | `convexSync` |
| --- | --- | --- | --- |
| Several people at once | No | Yes, CRDT | Yes, operational transform |
| Cursors of others | No | Yes | Approximate: block and offset |
| Offline | Local journal | Yes, with persistence | A queue of steps |
| Undo | ProseMirror | Yjs | ProseMirror |
| Data is in | Your database, as JSON | Your Yjs provider | Your Convex database |

The interface follows `adapter.capabilities`.

## 2. The adapter

`SyncAdapter` is in `packages/core/src/sync/types.ts`. It contributes extensions, and has a `status`, a number of `pending` changes, `flush()` and `destroy()`. The editor that attaches an adapter owns it. In React StrictMode a second editor is created and never mounted, so attaching happens on mount.

`PresenceAdapter` has the other people and takes the state of this person. A selection is a `StableRange`: block ids and offsets, not positions.

## 3. Yjs

```ts
const sync = yjsSync({ doc, provider, user: { id: "u1", name: "Sara" } });
```

It works with any provider that has the events of y-websocket or Hocuspocus. `yjsStorePersistence` keeps the document in a `KeyValueStore`.

### 3.1 Rules

1. The ProseMirror history is off, and undo is the one of Yjs. Both at once would conflict without an error.
2. Block ids are never assigned inside a remote change. An appended change there would reach ProseMirror and not Yjs, and the two would differ. Repairs run in a separate local transaction.
3. A client with an older schema becomes read-only when a newer one is in the document.
4. When the server refuses, the editor becomes read-only and keeps what was not sent.

### 3.2 The first content

Two people who open an empty document must not both fill it. Only the client that created the document passes `seed: { creator: true, … }`, and it writes only after the first sync and only if the document is still empty.

## 4. Convex

`convexSync({ api, … })` takes an object with the functions of your backend: `create`, `getSnapshot`, `submitSnapshot`, `getSteps`, `submitSteps` and `watch`. The package does not import Convex. [`apps/examples/convex-reference`](../../apps/examples/convex-reference) has a backend.

- Steps are strings to the server. It appends them only when the version matches, and otherwise the client pulls and sends again.
- The first content gets its block ids before it is stored, so that everyone starts with the same ids.
- A network error means offline and is tried again with growing pauses. An answer with a status goes to `error`. A refusal stops the retries.
- `transportPresence` carries cursors over any channel, with a lifetime for each entry.
- Permissions are checked in your functions. `mode` in the editor is only the interface.

The adapter is tested against a model of the backend and not against a live deployment.

## 5. Presence

Cursors are decorations. They are mapped through edits and rebuilt when presence changes. No cursor is drawn in the block where this person is composing, because a change of the DOM there ends the composition. Colors come from the person's id and pass a contrast check.

## 6. Comments

### 6.1 Model

The document has only a `comment` mark with a thread id. Threads and replies are in a `CommentStore` that you provide. A thread is anchored to text, to a block or to the page. The body of a comment is a small document.

### 6.2 Rules

| Case | What happens |
| --- | --- |
| Threads overlap | The text has several marks |
| The text of a thread is deleted | The thread stays, listed as detached with its quote |
| The text is copied | The copy has no thread. Cutting and pasting in the same editor keeps it |
| Mode `commentOnly` | Only adding and removing the comment mark is allowed |
| Export | Comments are left out |
| Undo | Adding a comment is not an undo step |

`can()` hides buttons. The server must check again.

## 7. Versions and differences

`diffDocs(before, after)` compares by block id. `saveVersion`, `restoreVersion` and `createMemoryVersionStore` are the base for a history, and `@muharrir/react` has the panel. Restoring is one undo step.

## 8. Saving without sync

`createSaveQueue` sends the latest content, one request at a time, with retries, and saves when the page is hidden. A conflict is reported with the other version, and `mergeDocuments` merges by block. The recipe is [autosave and recovery](../recipes/autosave-and-recovery.md).

## 9. Tests

Two to five simulated clients make random edits over a network that delays, repeats and drops. All must end with the same document, with unique ids. The seeds are random. Other tests cover the first content, version skew, denied access and presence during composition.
