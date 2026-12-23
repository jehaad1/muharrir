# Profiles, size and dependencies

One engine has to serve a comment box and a long document. A profile is a preset with a promise about its size.

## 1. The idea

Every profile has the same schema and the same data. A document from a comment box opens in the full editor without converting anything. What changes is the code that is loaded.

## 2. Presets

| Preset | For |
| --- | --- |
| `inline` | One line: a title, a label, a cell |
| `mini` | Marks and links in short text |
| `chat` | A message composer |
| `comment` | Comments: chat with task lists and highlights |
| `article` | Long text with media |
| `blocks` | A page of blocks with everything |
| `document` | A document with a toolbar, fonts and page breaks |
| `none` | The bare schema, to build your own |

The exact features of each preset are in [features](../generated/reference/features.md).

## 3. The chat composer

`createChatComposer` is the behavior without a view, and `<ChatComposer>` is the view.

- **Send.** Enter sends, or Mod-Enter with `submitOn`. It never sends while an input method is composing. The composer is cleared only after `onSubmit` resolves, so a failed message stays.
- **Attachments.** Files go to a tray beside the text and not into the document. Each has its progress, its error and a retry.
- **Drafts.** Kept per conversation in a store that you pass, and removed after sending.
- **Limits.** Characters, words, mentions and attachments. A message over a limit cannot be sent.
- **Quote and edit.** `quote()` inserts a quote with its author. `mode="edit"` edits a sent message in place.
- **Typing.** `onTypingChange` is throttled and has no content.
- **Messages.** Show them with `<Content>`, never with an editor.

## 4. Many editors on one page

1. Show content with `<Content>`. It has no editor and costs about 0.8 KB and less than 0.1 ms for each item. An editor costs 24 KB or more and over 1 ms.
2. `<LazyEditor>` shows the content and becomes an editor on a click, on focus or on the first key. The first key is not lost, and the caret goes to the place of the click.
3. Use `inline` or `mini` in rows and cells.
4. Shared caches hold only values that never change.

## 5. The size gate

`npm run size` bundles small apps against the built packages and adds up the compressed first download. `scripts/size-probe/budget.json` has one ceiling for each, and the ceilings go down, not up.

| First download, gzip | |
| --- | --- |
| `blocks`, React included | 355 KB |
| `comment` and `chat`, React included | 277 KB |
| `mini`, React included | 274 KB |
| The engine alone, with the chat features | 181 KB |

React DOM, ProseMirror and TipTap are about 180 KB of this.

How a small profile stays small:

- The full entry points carry every feature. `/lean` carries none and takes a `catalogue`. `/profiles` has the ready pairs.
- The order is the `catalogue` option, then the React context, then an error with a hint. An editor is never empty without a reason.
- The engine never imports a feature. Shared parts go through the registry or a small helper module.
- Every top-level `defineFeature(...)` is marked `/* @__PURE__ */`, and lists of features are built without spreads. Otherwise bundlers keep all of them.
- Services such as the journal, search and the agent are passed in by the full entry points.
- Measure the built `dist`, not the source.

## 6. Dependencies

A runtime dependency must be worth its size, and its license must allow it. GPL, AGPL and MPL are refused. `check-deps-budget` counts the packages: at most 25 for `core` and 30 for `react`. `check-licenses` reads the licenses from the lockfile.

| Package | Used by | Why |
| --- | --- | --- |
| `@tiptap/core`, `@tiptap/pm` | core | The engine. Only `kernel/` imports it |
| `@tiptap/markdown` | core | Reads and writes Markdown |
| `@tiptap/extension-list`, `@tiptap/extension-table` | core | Lists and tables. Column resizing is our own, because theirs does nothing from right to left |
| `prosemirror-collab` | core | The client of the operational transform sync |
| `re2js` | core | Regular expressions that take linear time. Loaded when a search uses one |
| `@floating-ui/dom` | react | Places menus |
| `yjs`, `y-prosemirror`, `y-protocols` | collab | Sync with Yjs |

A new dependency needs a row here. Ids, search folding, diffs, plurals, DOCX, XLSX and ZIP are our own code. So are the icons.
