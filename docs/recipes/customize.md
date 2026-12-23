# Make it yours

<!-- host:
import type { AIProvider } from "@muharrir/ai";
import type { JSONObject } from "@muharrir/core";
declare const send: (blockId: string) => void;
declare const publish: () => void;
declare const provider: AIProvider;
declare const doc: JSONObject;
-->

One short example of each way to change the editor from the outside. [Styling](../guide/styling.md), [Toolbar and menus](../guide/toolbar.md) and [Your own block](../guide/custom-block.md) explain them in full.

| You want to change | Use |
| --- | --- |
| Colors, type, corners, sizes | CSS variables that start with `--muharrir-` |
| What the menus and toolbars offer | `ui`, and your own buttons in `toolbar` |
| Something of yours inside the frame | `slots` |
| A whole part, such as the toolbar or a menu | `components` |
| How a part looks | `classNames` |
| The words | `locale` with a few messages of your own |
| The blocks | `extend` with your feature |

## Tokens

```tsx
import type { CSSProperties } from "react";
import { Editor } from "@muharrir/react";

<Editor style={{ "--muharrir-accent": "#0b6e55", "--muharrir-accent-hover": "#095844" } as CSSProperties} />
```

Set them on one editor, or on a class of yours for all of them. Check the contrast of your own colors. Only the built-in ones are checked.

## Items

```tsx
import { Editor, type HostBlockItem } from "@muharrir/react";

const signature: HostBlockItem = { id: "signature", title: "Signature", icon: "sparkles", group: "text", run: (e) => e.commands.insertText("Ada Lovelace") };

<Editor
  toolbar={["bold", "italic", "|", { id: "signature", label: "Signature", icon: "sparkles", run: signature.run }]}
  ui={{
    slash: { add: [signature], remove: ["toc"], order: ["lists", "text"] },
    blockMenu: { add: [{ id: "send", label: "Send to Ada", run: (blockId, e) => send(blockId) }], remove: ["m-lang"] },
    bubble: { items: ["bold", "italic", "link"] },
    palette: { add: [{ id: "publish", label: "Publish", group: "custom", run: publish }] },
  }}
/>
```

A row you add to the `/` menu is in the command palette too. `glyph` takes your own drawing in place of `icon`. Write names in the language of the reader. Define these objects outside the component, or memoize them.

## Slots

`header`, `beforeContent`, `afterContent` and `footer` take a node, or a function of the editor. A part that needs its own context goes in whole, for example an AI toolbar at the top:

```tsx
import { AIAssistant, AIToolbarButton } from "@muharrir/ai";
import { Editor, Toolbar } from "@muharrir/react";

<Editor toolbar={false} slots={{ header: <AIAssistant provider={provider}><Toolbar><AIToolbarButton /></Toolbar></AIAssistant> }} />
```

## Components

`Toolbar`, `StatusBar`, `FindBar`, `BubbleToolbar`, `MobileToolbar`, `SlashMenu`, `BlockHandle`, `BlockMenu`, `TableControls`, `MediaControls`, `CommandPalette`, `ShortcutsDialog`. Yours appears where and when the built-in one would, and reads the editor with `useEditorContext()`. A `/` menu of your own can use `editor.trigger`, `availableItems`, `filterItems` and `groupItems`.

## Class names

`root`, `editor`, `toolbar`, `content`, `statusBar`, `bubble`, `slash`, `blockMenu`, `handle`, `mobileToolbar`. They are added next to the classes of the editor, which live in the cascade layer `muharrir`. Rules of yours outside a layer win without `!important`.

## Words

```tsx
import { LOCALES } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const words = { ...LOCALES.en, messages: { ...LOCALES.en.messages, "editor.placeholder": "Dear diary" } };
<Editor locale={words} />
```

## Your own block

```tsx
import { defineNestedEditorBlock } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const recipeCard = defineNestedEditorBlock({ id: "recipeCard", storage: { kind: "attr" }, editor: { preset: "comment" }, label: "Recipe" });
<Editor extend={[recipeCard]} ui={{ slash: { add: [{ id: "recipeCard", feature: "recipeCard", title: "Recipe", run: (e) => e.commands.insertBlock("recipeCard", { doc }) }] } }} />
```
