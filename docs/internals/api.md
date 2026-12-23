# Public API

How the public API is shaped and why. The exact signatures are in [`etc/api`](../../etc/api), one file per package, written from the source and checked by `npm run verify`. The props of `<Editor>` are listed in [editor props](../generated/reference/editor-props.md) and the features in [features](../generated/reference/features.md).

Rules that hold everywhere:

- Everything is typed without `any`, and works with `exactOptionalPropertyTypes`.
- Every host callback that returns data returns a promise of JSON. That is what lets the same adapters cross the Expo bridge.
- A subscription returns a function that ends it.

## 1. Entry points

| Import | What it has |
| --- | --- |
| `@muharrir/core` | `createEditor`, `createContentEngine`, `defineFeature`, builders, stores, policy, types |
| `@muharrir/core/lean` | The same API without the built-in features: the caller passes `catalogue` |
| `@muharrir/core/profiles` | A preset with its own features only, for small editors |
| `@muharrir/react` | `<Editor>`, `<Content>`, hooks, all default UI |
| `@muharrir/react/lean`, `/profiles` | The same split for React |
| `@muharrir/react/ssr` | `<Content>` without hooks or contexts, for server components |
| `@muharrir/styles/muharrir.css` | The whole stylesheet, in cascade layers. `muharrir.flat.css` has no layers |
| `@muharrir/collab`, `/ai`, `/database`, `/export`, `/expo` | Optional packages. Core never imports them |

There are three ways to use the engine: `<Editor>` with a preset, your own layout around the same parts, and `createEditor` or `createContentEngine` without a page.

## 2. Options and features

`EditorOptions` is shared by `createEditor` and `<Editor>`. `<Editor>` adds the props of the interface (`theme`, `toolbar`, `ui`, `slots`, `components`, `classNames`).

`features` is typed per feature: `false` is off, `true` is the defaults, an object sets options. An unknown id or a wrong option does not compile. The order is preset, then `features`, then `extend`, then the checks for `requires` and `conflicts`. A missing requirement is an error that names the fix.

A feature that is off takes its schema, menu rows, shortcuts, paste rules and agent description with it.

## 3. Change events

`onChange` never serializes while a key is handled. It fires after 400 ms without changes and at most every 5 seconds during typing. Both numbers are options (`change.idleMs`, `change.maxWaitMs`). `editor.flush()` fires it at once.

The event carries getters, not data: `getJSON()`, `getHTML()`, `getMarkdown()`, `getText()` and `changes()` do their work when they are called. `source` says where the change came from: `local`, `remote`, `paste`, `drop`, `import`, `undo`, `redo`, `agent`, `api` or `migration`. `editor.markSaved(version)` clears `dirty`.

## 4. Block operations

`editor.blocks` addresses blocks by id, never by position: `get`, `list`, `insert`, `update`, `turnInto`, `move`, `duplicate`, `remove`, `select`, `sort`, `observe`. Each call is one transaction and one undo step. A call that a guard refuses (read-only mode, a locked block, a limit) returns `false` or an empty list.

`editor.commands.*` works on the selection. `editor.can().*` asks whether a command would run, and `editor.chain()` joins several into one step.

## 5. Events and hooks

Events observe: `editor.on(name, listener)`, or `onEvent` for all of them at once. `EventMap` in `packages/core/src/events/types.ts` is the list.

Hooks change what happens:

- `paste.hooks`: `transformPastedText`, `transformPastedHTML`, `transformPastedSlice`, in that order. A hook that throws is reported and the default continues.
- `policy`: allow or refuse copy, cut, paste, drop, export, upload, embed and AI, and mask text on the way out. See [`reliability.md`](reliability.md) §4.
- `uploader.beforeUpload`: answer with the address of a file you already have.

## 6. Adapters

An adapter is an object that the host writes. All of them are asynchronous and exchange JSON.

| Adapter | Job |
| --- | --- |
| `Uploader` | `sign(meta)` returns a pre-signed request, and the browser sends the file. `resolveUrl` signs reads for private files |
| `BookmarkResolver` | Reads the title and picture of a page. Runs on your server, because browsers cannot |
| `SyncAdapter`, `PresenceAdapter` | Live editing and cursors, see [`collaboration.md`](collaboration.md) |
| `CommentStore` | Threads and replies |
| `DocumentStore`, `KeyValueStore` | Saving and local drafts, see [`stores.md`](stores.md) |
| AI provider | Streams text through your proxy, see [`ai.md`](ai.md) |
| Database adapter | Fields, rows and views, see [`database.md`](database.md) |

`@muharrir/testing` has contract suites for the stores and drivers for tests.

## 7. Errors

Expected failures return `Result`. Other failures are a `MuharrirError` with a stable `code`, and reach the host through `onError` and the `error` event. Library code never writes to the console: it uses the `logger` option.

## 8. The Expo subset

Everything that crosses the bridge is JSON or an async function. `DomEditorProps` has the props, `DomEditorHandle` the calls. A call returns nothing: answers come back through `onEvent`, for example `requestSnapshot(id)` and the `snapshot` event. See [`platforms.md`](platforms.md) §4.

## 9. Stability

See [`versioning.md`](versioning.md).
