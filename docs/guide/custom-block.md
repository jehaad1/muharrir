# Your own block

Add a block that does not exist yet, such as a recipe card or a product. There are two ways: a frame with an editor inside, or a block you define in full.

<!-- demo: custom-block -->

## A block with an editor inside

This needs one call. People write in the block as they would in any editor:

```tsx
import { build, defineNestedEditorBlock } from "@muharrir/core";
import { Editor, type EditorUI } from "@muharrir/react";

const recipeCard = defineNestedEditorBlock({
  id: "recipeCard",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
  label: "Recipe",
});

const ui: EditorUI = {
  slash: {
    add: [
      {
        id: "recipeCard",
        feature: "recipeCard",
        title: "Recipe",
        run: (editor) => editor.commands.insertBlock("recipeCard", { doc: build.doc(build.p()) }),
      },
    ],
  },
};

export const Page = () => <Editor preset="blocks" extend={[recipeCard]} ui={ui} />;
```

`storage: { kind: "attr" }` keeps the inner document inside the block. `{ kind: "reference" }` keeps only an id, and the document lives in a store of yours, so two pages can show the same one. See [Drafts and nested editors](../recipes/drafts-and-nested.md).

Pass `extend` a list that does not change between renders.

## A block you define in full

Muharrir is built on TipTap, so a block is a TipTap node inside a feature. Install `@tiptap/core` in the same version that `@muharrir/core` uses.

```ts
import { defineFeature } from "@muharrir/core";
import { mergeAttributes, Node } from "@tiptap/core";

export const product = defineFeature({
  id: "product",
  group: "structure",
  nodes: ["product"],
  blockAttrs: { types: ["product"], keys: ["id"] },
  sanitize: {
    nodes: { product: (attrs) => ({ ...attrs, name: String(attrs["name"] ?? "").slice(0, 200) }) },
  },
  extensions: () => [
    Node.create({
      name: "product",
      group: "block",
      atom: true,
      addAttributes: () => ({
        name: {
          default: "",
          parseHTML: (element) => element.getAttribute("data-name") ?? "",
          renderHTML: (attrs) => ({ "data-name": attrs["name"] }),
        },
      }),
      parseHTML: () => [{ tag: "div[data-product]" }],
      renderHTML: ({ node, HTMLAttributes }) => [
        "div",
        mergeAttributes(HTMLAttributes, { "data-product": "" }),
        String(node.attrs["name"]),
      ],
      renderMarkdown: (node) => `**${String(node.attrs?.["name"] ?? "")}**`,
    }),
  ],
});
```

What each part is for:

- `blockAttrs` gives the block a stable id, so code, comments and links can point at it.
- `sanitize` cleans the attributes of every document that is loaded or pasted. Do not trust them without it.
- `parseHTML` and `renderHTML` are used for the screen, for copy and paste, and for exports.
- `renderMarkdown` is what Markdown shows. Without it, Markdown gets only the text inside the block, and the report lists the block as a loss. This block keeps its name in an attribute, so nothing of it would be written.

Use it like the first one, with `extend={[product]}`, and insert it with `editor.commands.insertBlock("product", { name: "Lamp" })`. Style it with your own CSS on `[data-product]`.

## Everywhere else the document goes

A document with your block needs the feature wherever it is opened. That is the editor, `<Content>` and your server:

<!-- host:
import type { AnyFeature } from "@muharrir/core";
declare const product: AnyFeature;
-->
```ts
import { createContentEngine } from "@muharrir/core";

export const engine = createContentEngine({ preset: "blocks", extend: [product] });
```

An editor without the feature removes the block when it loads the document, and says so in `onLoadIssues`.

## A feature with options and keys

`defineFeature` also takes `options`, `requires`, `messages` for translated text and `agent`, a description for AI. Turn your feature off like any other, with `features={{ product: false }}`.

To add a shortcut, see [Keyboard](keyboard.md).
