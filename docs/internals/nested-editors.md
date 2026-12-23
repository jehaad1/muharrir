# Editors inside editors

How to use it is in the [recipe](../recipes/drafts-and-nested.md). This page explains the models and the rules at the border.

## 1. Four models

| Model | The content is in | Undo | Use it for |
| --- | --- | --- | --- |
| A. Container block | The same document | Shared | Almost everything: callouts, toggles, columns, cells, your own cards |
| B. Island, stored in the block | An attribute of the block, as JSON | Its own | Small content that needs other features, another language or its own undo |
| C. Island, stored by reference | Another document, by `docId` | Its own | Synced blocks, linked pages, content with its own live sync |
| D. Short-lived editor | A popover or panel | Its own | A comment box, a prompt |

If it can be a container block, make it one. In model B the whole content is one attribute, so when two people edit it at the same time the last write wins. For shared content use A or C.

## 2. What a child inherits

From the page: theme, language, uploader, people and pages, stores, policy and mode. A child can be stricter than its parent and never less strict. Its own: features, schema, history, selection and limits.

## 3. Making one

```ts
const note = defineNestedEditorBlock({
  id: "note",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
});
```

| Option | Default | Meaning |
| --- | --- | --- |
| `storage` | | `attr`, or `reference` with a `NestedDocumentStore` on the editor (`nestedStore`) |
| `lazy` | `visible` | When the child editor is made: `visible`, `focus` or `eager`. Before that it is static HTML |
| `maxDepth` | 2 | From 1 to 4 |
| `onMissing` | `placeholder` | Or `empty`: an empty editor that creates the document |
| `history` | `isolated` | Or `proxy`: undo in the page also goes back in the child |

A reference block stores the `docId`, a title and a short preview, and never the content. `maxLive` limits how many child editors exist at once. The one that was used longest ago becomes static again. It is saved first, and an editor with the focus is never closed.

## 4. The border

| Situation | What happens |
| --- | --- |
| Events inside the child | The parent ignores them |
| A click on the frame | Selects the block. A click on the content focuses the child |
| Arrow down on the last line, arrow up on the first | The focus moves to the parent at once, so the next key is not lost |
| An arrow in the parent toward the block | Goes into it |
| `Esc` in the child | Selects the block |
| Backspace in an empty child | Selects the block. The next press deletes it |
| Undo | Belongs to the editor that has the focus |
| Saving | Changes are written after a short pause, and at once on `Esc`, on blur and on unmount |
| A change from elsewhere | Reloads the child, unless it has text that is not saved yet |
| The search bar | Also finds text in child editors, and replaces there |

## 5. Limits and problems

- A page that contains itself is found by the chain of document ids and shows a placeholder.
- A missing document shows a placeholder. The page is not changed.
- Too many levels: inserting is refused.
- Copying a block of model B copies the content with new ids. Copying one of model C makes a second window on the same document.
- Many children in one page are cheap while they are static. See [`performance.md`](performance.md).

The rows are under `EC-NST` in [`edge-cases.md`](edge-cases.md).
