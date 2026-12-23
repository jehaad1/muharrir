# Performance

Long documents must stay quick, and small editors must stay cheap. The limits are tests, so that a change that makes the editor slower fails.

## 1. Sizes

| Blocks | What to expect |
| --- | --- |
| Up to 5,000 | No special mode |
| 5,000 to 20,000 | Large-document mode turns on by itself |
| 20,000 to 50,000 | Works, with a load time of seconds |
| More | Split the document into pages, or show it with `<Content>` |

## 2. Budgets

The enforced numbers are in [`perf-budget.json`](../../perf-budget.json). They cover the time until the editor is ready, the time for a key, the first search, a large paste, memory, and a leak check of 100 mounts. Budgets only get stricter.

```sh
npm run perf            # Chromium: ready, keys, memory, leaks
npm run perf:headless   # Node: load, ids, keys, serialize, search, paste
```

Run them alone on a quiet machine. A busy machine makes them fail for no reason in the code.

The size of the first download has its own gate, `npm run size`. See [`profiles.md`](profiles.md) §5.

## 3. Rules

### 3.1 Rendering

1. Text blocks are plain DOM. React draws only blocks that need controls.
2. `content-visibility` is banned on editable text. It places the caret wrongly after jumping to the end of a document. `<Content>` may use it, because it has no caret.
3. Above 5,000 top-level blocks, each block is laid out alone with `contain: content`.
4. Search hits, cursors and previews are decorations, never content. They are mapped through edits, and rebuilt only where something changed.
5. React components subscribe to small derived values. Typing a character should not render the toolbar.
6. Layout is measured in one place, `PositionService` ([`geometry.md`](geometry.md)), and only while something is open.

### 3.2 Transactions

1. The work for one transaction depends on the edit and not on the document. A test fails when a key visits the whole document.
2. Block ids are kept by our own plugin, which looks at changed ranges only.
3. Two documents are never compared with `JSON.stringify`.
4. `getJSON`, `getHTML` and `getMarkdown` read the whole document, so they run only when someone calls them.
5. Stored JSON leaves out default values.
6. Changing many blocks uses one step. One step per block copies the parent each time, which is quadratic.
7. Pasted content has limits on bytes, elements and table cells.

### 3.3 Loading

Rare code is loaded when it is needed: paste cleaners, equations, emoji, regular expressions, table grips, dialogs. A module that is loaded lazily must not also be exported from an entry point, or it returns to the first download.

## 4. The harness

`apps/playground/perf.html?blocks=5000&preset=blocks` draws one editor over a generated document. `tests/perf/editor.perf.spec.ts` drives it in Chromium, and `packages/core/tests/perf.test.ts` measures the engine without a page. Documents are generated from a seed, so two runs measure the same text.
