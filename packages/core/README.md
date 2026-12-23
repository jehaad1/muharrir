# @muharrir/core

The engine of Muharrir (محرّر): documents, features, commands, search, stores and conversions. It needs no React, and no DOM until you mount it, so it also runs in Node and in workers. It is built on TipTap 3 and ProseMirror.

```ts
import { build, createEditor } from "@muharrir/core";

const editor = createEditor({
  preset: "blocks",                       // inline | mini | chat | comment | article | blocks | document | none
  features: { heading: { levels: [1, 2, 3] }, history: false },   // a wrong name is a type error
  content: build.doc(build.h(1, build.text("Hello")), build.p(build.text("مرحبا", build.marks.bold()))),
});

editor.commands.toggleBold();                       // each command is one undo step
editor.blocks.insert({ type: "paragraph", text: "x" }, { endOf: "doc" });   // by id, not by position
editor.search.setQuery({ term: "محمد" });           // also finds مُحَمَّد
editor.agent.applyOperations([{ op: "replace_text", find: "x", replace: "y" }]);  // all or nothing
editor.getJSON();  editor.getHTML();  editor.getMarkdown();   // Markdown comes with a report of what it lost
```

## Entries

| Import | For |
| --- | --- |
| `@muharrir/core` | Everything: every built-in feature and service |
| `@muharrir/core/lean` | The same functions with no features inside. You pass the `catalogue` |
| `@muharrir/core/profiles` | Ready-made `{ preset, catalogue }` pairs for `inline`, `mini`, `chat`, `comment` and `article` |

## What is inside

| For | Start with |
| --- | --- |
| An editor | `createEditor`, `defineFeature`, `defineNestedEditorBlock` |
| Converting and checking documents | `createContentEngine`, `applyOperations`, `build` |
| Saving | `createSaveQueue`, the `journal` option, `indexedDbKeyValue`, document stores |
| Versions and comments | `saveVersion`, `diffDocs`, `createMemoryVersionStore`, `createMemoryCommentStore` |
| Uploads | `createEndpointUploader` |
| Live editing | `openOtSync` |
| Rules | `composePolicies`, `createRedactor` |
| Languages | `LOCALES` with `en` and `ar` |

[`examples/headless.ts`](examples/headless.ts) runs in plain Node.

[Installing](../../INSTALL.md) shows how to add the packages to your app. Start with [Content](../../docs/guide/content.md), [Saving and recovery](../../docs/guide/saving.md) and [Security](../../docs/guide/security.md).
