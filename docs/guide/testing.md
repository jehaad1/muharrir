# Testing your integration

You can test most of your code without a browser. `@muharrir/testing` has helpers for typing, for documents and for checking your own stores.

Install `@muharrir/testing` as a development dependency, next to `vitest` 4 and `fast-check` 4.

## Test content without a page

The engine runs in plain Node, so a test of your documents needs no setup:

```ts
import { build, createEditor } from "@muharrir/core";
import { expect, it } from "vitest";

it("adds a closing line", () => {
  const editor = createEditor({ preset: "blocks", content: build.doc(build.p(build.text("Hello"))) });
  editor.blocks.insert({ type: "paragraph", text: "Bye" }, { endOf: "doc" });
  expect(editor.getText()).toContain("Bye");
  editor.destroy();
});
```

## Type and press keys

For keys the editor must be on a page. jsdom is enough:

```ts
// @vitest-environment jsdom
import { createEditor } from "@muharrir/core";
import { press, type } from "@muharrir/testing";
import { expect, it } from "vitest";

it("makes a heading", () => {
  const element = document.body.appendChild(document.createElement("div"));
  const editor = createEditor({ preset: "blocks" });
  editor.mount(element);
  type(editor, "# Title");
  press(editor, "Enter");
  expect(editor.getHTML()).toContain("<h1");
});
```

`press(editor, "k", { mod: true })` presses a shortcut. `caretIn(editor, "Hello")` puts the caret after a word, and `selectText` selects one.

jsdom has no layout. If a test complains about `getClientRects`, add this to your setup file:

```ts
Range.prototype.getBoundingClientRect = () => new DOMRect();
Range.prototype.getClientRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
Element.prototype.scrollIntoView = () => undefined;
```

Test positions of menus and dragging in a real browser.

## Test your page in a browser

With Playwright, find the text by its role and type into it:

<!-- host: declare const page: { goto(url: string): Promise<void>; getByRole(role: string, options: { name: string }): { click(): Promise<void> }; keyboard: { type(text: string): Promise<void>; press(key: string): Promise<void> } }; -->
```ts
await page.goto("/notes/1");
await page.getByRole("textbox", { name: "Meeting notes" }).click();
await page.keyboard.type("Hello");
await page.keyboard.press("ControlOrMeta+b");
```

The name comes from `ariaLabel`. Use `ControlOrMeta`, because the shortcuts follow the system.

If your page saves after a pause, wait for the request and not for a fixed time.

## Fakes for the things you connect

Each adapter has a version that lives in memory:

| For | Use | From |
| --- | --- | --- |
| Comments | `createMemoryCommentStore` | `@muharrir/core` |
| Versions | `createMemoryVersionStore` | `@muharrir/core` |
| Documents | `memoryDocumentStore` | `@muharrir/core` |
| Drafts, journal, outbox | `memoryKeyValue` | `@muharrir/core` |
| Databases | `memoryDatabaseAdapter` | `@muharrir/database` |
| AI | `scriptedProvider` | `@muharrir/ai` |

## Check your own store

If you write a store, run the same tests that the built-in ones pass:

<!-- host:
import type { DocumentStore } from "@muharrir/core";
declare const myDocumentStore: () => DocumentStore;
-->
```ts
import { documentStoreContract } from "@muharrir/testing";

documentStoreContract("my store", () => myDocumentStore());
```

It checks saving, conflicts and what happens when one save arrives twice. `keyValueStoreContract` and `nestedStoreContract` do the same for the other kinds.

## Documents to test with

```ts
import { generateDoc, HOSTILE_DOCS } from "@muharrir/testing";

const long = generateDoc({ blocks: 2_000, mix: "rich", seed: 1 });
console.log(long, HOSTILE_DOCS.length);
```

`generateDoc` makes the same document for the same seed. `HOSTILE_DOCS` has broken and unsafe ones. Run them through your import and save code. `arbitraryDoc` makes random ones for fast-check.
