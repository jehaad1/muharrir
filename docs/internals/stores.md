# Stores and saving

Where state lives, and how nothing gets lost between a key press and your database.

## 1. Five places

| Place | Holds |
| --- | --- |
| The document | The content. Nothing else is saved as content |
| Editor slices | Small typed state of features and interface |
| `KeyValueStore` | Drafts, the journal, preferences, the outbox |
| `DocumentStore` | Whole documents in your backend |
| Scratch stores | State that should disappear |

## 2. `DocumentStore`

`load`, `save`, and optionally `subscribe`, `list`, `delete` and `versions`. A save names the version it is based on and a `saveId`. The answer is a new version with a hash, a conflict with the other content, or an error. An editor never writes over a newer version.

Building blocks: `memoryDocumentStore`, `composeDocumentStores` (a cache in front of a backend), `mirrorStores`, `verifiedDocumentStore` (compares hashes), `chunkedDocumentStore` (for backends with a size limit) and `leaderDocumentStore` (one tab writes). `createSaveQueue` sends saves in order.

## 3. `KeyValueStore`

`get`, `set` with an optional lifetime, `delete`, and optionally `list`, `clear` and `subscribe`. There are stores for memory, web storage and IndexedDB, and the wrappers `namespaced` and `encrypted`.

A registry gives each purpose its own store: `prefs`, `drafts`, `journal`, `outbox` and `cache`. With `ephemeral` everything stays in memory. When storage is full or blocked, the store continues in memory and says so once.

## 4. Journal and recovery

The journal is off until you pass `journal: { store, docId }`.

- It writes a snapshot after 2 seconds of rest, at most every 5 seconds, and when the page is hidden.
- There are 3 slots with a hash each. A write that was cut off damages only one of them.
- Documents with 400 or more top-level blocks are stored as a snapshot and small changes.
- Snapshots are kept for 14 days and up to 50 MB.
- A record from a newer version of the library is left alone and reported.
- With `sync` the journal is off, because the adapter keeps what was not sent.

After a crash, `editor.recovery` has the snapshot. A banner offers to restore it or discard it. It is never restored by itself. An editor that nobody has typed in writes nothing.

## 5. Slices

`createSliceStore` has slices with an initial value, a key and optional persistence with a version and a `migrate` function. A value that cannot be migrated becomes the initial value. Components read slices through selectors, so a change draws only what depends on it. No state is kept in modules.

## 6. Scratch stores

`createScratchStore` is for a comment box or a prompt. It is released with the component, after its lifetime, or when its key changes.

## 7. Several tabs

`createWriterElection` picks one tab with a Web Lock, and the others follow. The outbox for chat messages uses it, so a message is sent once. When the first tab closes, another one takes over.

## 8. Tests

Each interface has contract tests in `@muharrir/testing`. Run them against your own store. Faulty stores in the tests cut, repeat, reorder and damage writes. The rows are under `EC-STO` and `EC-SAV` in [`edge-cases.md`](edge-cases.md).
