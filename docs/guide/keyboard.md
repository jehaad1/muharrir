# Keyboard

Everything in the editor works without a mouse. This page has the keys people use most, how to add your own, and how to find out what a key does.

## The most useful keys

`Mod` is `⌘` on a Mac and `Ctrl` elsewhere.

| Keys | What they do |
| --- | --- |
| `/` | Insert a block |
| `Mod+Alt+K` | Search all commands |
| `Mod+Alt+H` | Show all shortcuts |
| `Mod+F` | Find and replace |
| `Mod+Shift+↑` or `↓` | Move the block |
| `Mod+D` | Duplicate the block |
| `Mod+A` | Select the block, then the whole document |
| `Esc` | Close a menu, then select the block |
| `Esc`, then `Tab` | Leave the editor |

[All shortcuts](../generated/reference/shortcuts.md) has the rest. People also type Markdown: `# ` makes a heading, `- ` a list, `[] ` a task and `> ` a quote.

## Tab

In block editors `Tab` indents, so `Esc` then `Tab` is the way out for people who only use a keyboard. If your page is a form and `Tab` should always move on, change it:

```tsx
import { Editor } from "@muharrir/react";

<Editor features={{ behaviors: { tabMode: "focus" } }} />;
```

Inside a list or a table `Tab` keeps its job.

## Add a shortcut

A small extension connects a key to a command of yours:

```tsx
import { createKernelExtension } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const signature = createKernelExtension({
  name: "signature",
  plugins: () => [],
  commands: {
    insertSignature: () => ({ commands }) => commands.insertContent("Ada Lovelace"),
  },
  keys: { "Mod-Alt-s": "insertSignature" },
});

const extensions = [signature];

export const Page = () => <Editor extensions={extensions} />;
```

Write keys with a hyphen: `Mod-Alt-s`. A built-in shortcut on the same key wins unless you raise `priority`.

Some keys never reach a page, because the browser keeps them: `Mod+T`, `Mod+N`, `Mod+W`, `Mod+Q`, `Mod+L` and `Mod+R`.

## Find

By default `Mod+F` opens the editor's own find bar while the caret is in the text. To leave the key to the browser:

```tsx
import { Editor } from "@muharrir/react";

<Editor findShortcut="native" />;
```

`both` opens the two together. The browser's find cannot see text inside a closed toggle, and the editor's can. See [Search](search.md).

## What does this key do?

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
console.log(editor.diagnostics.explainKey({ key: "k", metaKey: true, altKey: true }));
```

It lists each rule that looked at the key, and the one that took it.
