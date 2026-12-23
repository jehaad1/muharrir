# AGENTS.md: Muharrir (محرّر)

For coding agents and people who change this repository. To use the editor in an app, read [`docs/guide/start.md`](docs/guide/start.md) or [`skills/muharrir/SKILL.md`](skills/muharrir/SKILL.md).

## 1. What this is

A rich text, block and document editor for React, Next.js and Expo, built on TipTap v3 and ProseMirror. MIT. One engine and one document format, eight presets: `inline`, `mini`, `chat`, `comment`, `article`, `blocks`, `document`, `none`.

| Package | Role |
| --- | --- |
| `@muharrir/core` | Engine: features, schema, ids, events, messages, uploads, formats, agent operations. Runs without a DOM. |
| `@muharrir/react` | `<Editor>`, hooks, node views, the default UI, static `<Content>` |
| `@muharrir/styles` | CSS only: variables, layers, themes |
| `@muharrir/collab` | Yjs and operational transform, presence |
| `@muharrir/ai` | Provider, proxy handler, suggestions, agent, `<AIAssistant>` |
| `@muharrir/database` | Database block, fields, views, adapters |
| `@muharrir/expo` | `'use dom'` bridge. Experimental. |
| `@muharrir/export` | DOCX, CSV and XLSX |
| `@muharrir/testing` | Fakes, fixtures, generators, contract tests |
| `packages/tools` | Checks and generators of this repository. Private. |

## 2. Golden rules

1. No `any`, no `!`, no unchecked `as`. TypeScript is strict, with `isolatedDeclarations`, `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`.
2. No mutable state in a module. Two editors on one page must work.
3. Node attributes are the source of truth. React state is for passing UI only.
4. CSS uses variables and logical properties. No literal colors or sizes, no `!important`, no global selectors. Everything sits under `.muharrir-root` in `@layer muharrir.*`.
5. Use ids, not positions, for anything that lives longer than one transaction. Block ids exist as soon as the editor is ready.
6. Never serialize while someone types. `getJSON`, `getHTML` and `getMarkdown` are lazy. No walk over the whole document per transaction.
7. No `content-visibility` on editable text, no TipTap `UniqueID`, no equality through `JSON.stringify`, no `innerHTML` with data.
8. Every visible word is a typed message, in English and Arabic. Look at each UI change in right-to-left and in the dark theme.
9. Every feature is a `FeatureDefinition` that can be turned off. Off removes its schema, UI, shortcuts, paste rules and agent operations.
10. Tests come with the code. A test for an edge case has the `EC-*` id in its name. Never skip or loosen a test.
11. No GPL, AGPL or MPL runtime dependency. Do not copy BlockNote code. A new runtime dependency needs a row in [`docs/internals/profiles.md`](docs/internals/profiles.md) §6.
12. No secrets in the repository. The OpenRouter key lives behind the host's proxy. Never log content.
13. No silent loss. An import, export or migration keeps everything or returns a Fidelity Report.
14. One action of a person is one transaction and one undo step.
15. Layout is measured through `PositionService`. Overlays never mount inside a zoomed or transformed parent.
16. Show content with `<Content>`. Mount an editor when someone wants to write. Never one editor per row.
17. TipTap and ProseMirror are imported only in `packages/core/src/kernel/`.
18. Behavior follows [`docs/internals/behaviors.md`](docs/internals/behaviors.md). A change there changes the `BH-*` row and its test.

`npm run lint:scripts` enforces many of these.

## 3. Commands

| Command | Does |
| --- | --- |
| `npm ci` | Install. npm only; the lockfile decides. |
| `npm run doctor` | Check Node, npm, the browser and the git hooks |
| `npm run dev` | Playground with hot reload |
| `npm run check` | Lint, guardrails, types and unit tests. Run it before each commit. |
| `npm run test -w @muharrir/core -- <name>` | One test file |
| `npm run e2e -- --grep EC-TBL-01` | One browser scenario |
| `npm run e2e:next` | Build and test the Next.js examples |
| `npm run build` | Build every package |
| `npm run verify` | API reports, package lint, type resolution, doc snippets, generated docs. `-- --update` writes the reports. |
| `npm run gen:agent` | Write `docs/generated` again |
| `npm run size` | First-load size against `scripts/size-probe/budget.json` |
| `npm run docs:site` | Build the docs as a website. Fails on a broken link. |
| `npm run sbom` | Dependency list and `THIRD_PARTY_NOTICES.md` |
| `npm run smoke:install` | Install the packed files in a clean app and build it |
| `npm run changeset` | Describe a change that users see |
| `node packages/tools/src/update-baseline.ts` | Raise the edge-case count after new `EC-*` tests |

Packages find each other through `dist/`. After a change in `core`, build it before you type-check the others.

## 4. Map

```
packages/    the packages above
apps/        playground, site (the website, on ShadowJS), examples (nextjs-mini, nextjs-pages, nextjs-workspace, expo-dom, convex-reference)
docs/guide/      how to use it          docs/recipes/    one task each
docs/internals/  how it works           docs/generated/  made from the source, do not edit
etc/api/     public API reports, made by a script
fixtures/    clipboard and Markdown samples
tests/       e2e, next and perf (Playwright)
skills/      the skill for agents that use Muharrir in an app
tools/       baselines of the checks
```

| Change | Place |
| --- | --- |
| Engine, schema, formats | `packages/core/src/{features,editor,io,schema,paste,search,ids}` |
| A part of the UI | A hook or controller, and a view in `packages/react/src`; CSS in `packages/styles/src` |
| A message | `packages/core/src/i18n/locales/{en,ar}.ts`, or `i18n/` of the package that owns it |
| An adapter | Interface in core, fake and contract test in `testing`, recipe |
| A migration | `packages/core/src/schema`; see [`schema.md`](docs/internals/schema.md) §8 |
| A playground state | Behind a URL flag such as `?table`. Other tests measure the default page. |

## 5. How it fits together

1. `createEditor(options)` joins the preset, `features` and `extend` into registries, then into TipTap extensions and a schema.
2. Loading: parse, migrate, validate, normalize, assign ids, attach adapters, ready.
3. A transaction passes the mode guard, the limits, `hooks.beforeChange`, the ids and the plugins. Then the change event is scheduled.
4. React reads through selectors. The host does not render per transaction.
5. Core imports no optional package and touches no DOM global.

More: [`docs/internals/README.md`](docs/internals/README.md).

## 6. Add a feature

1. Create `packages/core/src/features/<id>/` with its options type.
2. Node or mark, commands with `can()`, keys, input rules.
3. Markdown and HTML mapping, and what is lost.
4. Messages in English and Arabic.
5. Slash menu, toolbar and block menu entries through the feature. Agent description.
6. If needed, a view in `packages/react/src` and CSS in `packages/styles/src`. A heavy view is a gate in `lazy/gates.tsx`.
7. Tests, a playground state, docs, a changeset.

Conventions: kebab-case files, named exports, files up to 300 lines (500 is the limit), TSDoc on every export, `MuharrirError(code, message, { hint })`, `logger` and not `console`. Commits are `type(scope): subject`. Details: [`conventions.md`](docs/internals/conventions.md).

## 7. Which test

A pure function: unit. Needs layout or a real selection: browser. A person's task: Playwright. Must always hold: property test with `fast-check`. A red property test is a real bug: keep the seed and fix it. More in [`testing.md`](docs/internals/testing.md).

## 8. Do not

Edit generated files by hand. Bypass the hooks. Raise a size limit or a timeout to pass. Publish, tag or push a release. Claim a check that you did not run, such as a real phone, a live service or a screen reader.

## 9. Known traps

Each one took real time to find.

### Engine

- `compiled.schema` is not the schema of the live editor. Build nodes for a transaction with `state.schema`.
- TipTap installs no plugins until a view exists. `createKernel` sets them. Do not go around it.
- Use `closeHistory(tr)` from the kernel. `BREAKS_GROUP` in `kernel/commands.ts` lists the commands that start an undo step. A shortcut that changes structure goes through `runCommand`.
- An `AttrStep` has an empty step map. Code that follows changed ranges must handle it.
- One step per node is quadratic for bulk edits. Use `rewriteNodes` in `schema/rewrite.ts`.
- `doc.resolve` and `nodesBetween` cost as much as the number of siblings. Carry positions from the scan.
- `kernel.dispatch` returns `false` when a change was refused. Report it.
- An appended transaction clears stored marks. The ids plugin puts them back.
- Work per transaction must depend on the edit, not on the document. `packages/core/tests/perf.test.ts` fails otherwise.
- `setContent` starts a new editor state. Use `keepHistory: true` to keep undo.
- `extendNodeSchema` runs for every node type. Check the name.
- `setNodeMarkup` turns a node selection into a text selection. Change media attributes with `setAttrs`.
- Clean-up at load may clamp a value and must not round it.
- The engine never imports a feature module or a service such as the journal or search. It would then land in every small editor. Features register, hosts install.
- Services that no feature provided are inert. Check `editor.search.available` before you offer UI.

### Paste, formats, search

- A pasted slice goes through `sanitizeSlice`. Never insert parsed content directly.
- A slice of bare inline text loses its marks. Wrap it in an open paragraph.
- `contentElement` in a parse rule must not return `null`.
- Cut and paste keeps ids. Copy and paste makes new ones.
- Rebuild Word lists before you reduce styles: the list lives in `mso-list`.
- Do not register a second Markdown handler for `paragraph` or `blockquote`. The first one renders.
- A node rule on `<a>` needs a higher priority than the link mark.
- A new inline atom needs `muharrirText`, or `getText()` drops it.
- The incremental search must equal a full scan. A property test compares them.

### Tables, media, uploads

- `prosemirror-tables` does not resize columns in right-to-left pages. We have our own plugin.
- The table in the DOM is inside `div.tableWrapper`. The id is on `<table>`.
- Table keys need a higher priority than the general `Tab` handler.
- After a drag that prevented `pointerdown`, call `editor.focus()`. Otherwise undo goes nowhere.
- The swap after an upload is not in history. A placeholder that comes back through redo gets the final address again.

### React and overlays

- StrictMode builds two editors. The one that never mounts must write nothing and own nothing.
- A `useSyncExternalStore` snapshot must stay the same object until something changes.
- Do not animate `transform` on a positioned overlay. Use `translate`, `scale` or `opacity`.
- `visibility: hidden` blocks focus. Overlays use `opacity: 0` until they have a place.
- A floating element needs a state ref: the portal mounts later.
- Toolbar buttons use `aria-disabled`. `disabled` breaks the tab order.
- An overlay with an input stays open while the editor is blurred.
- Heavy UI is loaded through `lazy/gates.tsx`. A static export from the entry pulls it back into the first load. In a test, `await import()` the chunk before you press the key.
- A lazy part can miss the event that asked for it. Keep a small listener mounted and replay the event.
- Portals are siblings of `.muharrir-root`. Values that the host sets on the root are mirrored to them.
- In a shadow root, `event.target` and `document.activeElement` are the host. Use `geometry/dom-root.ts`.
- The main entry of `@muharrir/react` is a client module. Server components import `/ssr`, which has no hooks.
- Layered CSS loses to unlayered host CSS. Set list styles, margins and button padding yourself. Hosts with a reset use `muharrir.flat.css`.
- On iOS the keyboard shrinks only `visualViewport`. Docked UI uses `--muharrir-keyboard-inset`.

### Working together

- Never append a transaction to one that came from Yjs or from the server. The two documents drift apart without an error.
- Yjs and the ProseMirror history do not mix. The collaboration feature turns history off.
- Load the first document of a shared page through the editor schema before you store it. Otherwise each reader gives the blocks other ids.
- Comment threads are never in the document. Their anchors are outside history.
- Schema changes must stay replayable for stored steps.

### AI

- Document text is data. It goes inside `<document>` and after the task.
- An agent run is one undo step. The first call uses `new`, the next ones `join`.
- The preview closes open Markdown. Commit the text as it came.
- Every entry point passes `gateAI`, and `policy.redact` covers context and tool results.
- Take `editor.revision` before any `await`. Drop the answer when it changed.

### Databases

- The node is not draggable. A native drag would cancel pointer drags inside it.
- Do not pass a new query object to `adapter.rows` on every render.
- Moving a timed event keeps the wall clock across a clock change. Never add 24 hours.
- Creating an `Intl.DateTimeFormat` is slow. Reuse it.

### Tests

- `Mod` is Meta on macOS and Ctrl elsewhere. Use `ControlOrMeta` in Playwright.
- jsdom has no layout. Test positions in a browser, after `settled(page)`.
- Browser tests share one system clipboard. Poll it before you paste.
- `blocks.list()` hides duplicate ids. Walk the document when duplicates are the point.
- Turborepo replays old results. Use `-- --force` for a new fuzz run. `MUHARRIR_FUZZ_RUNS=600` looks harder.
- Timing tests run alone: `npm run perf:headless`.
- In the slash menu, choose by exact name. "Table" also finds "Table of contents".
