# Features

Everything in the editor is a feature. Turn one off, and its button, shortcut, menu row and paste rule go with it.

<!-- demo: blocks -->

## Turn features on and off

```tsx
import { Editor } from "@muharrir/react";

<Editor
  preset="blocks"
  features={{
    video: false,
    heading: { levels: [1, 2, 3] },
    fontFamily: true,
  }}
/>;
```

`true` turns a feature on, `false` turns it off, and an object sets its options. A wrong name or option is a type error.

[All features](../generated/reference/features.md) lists each one with its shortcuts, its options and the presets that include it.

A document that uses a feature you turned off loses that part when it loads. `onLoadIssues` names it. Turn features off before people write, not after.

## Text color, size and font

`document` has all three. `blocks` and `article` have color only. Turn the others on like any feature:

```tsx
import { Editor } from "@muharrir/react";

<Editor
  preset="blocks"
  features={{ fontSize: { min: 10, max: 72 }, fontFamily: true, textColor: true }}
  paste={{ colors: "map", fonts: "map" }}
/>;
```

Colors are stored by name, such as `red`, so they fit light and dark. People can also pick any color, and that one stays as it is. `Mod+Shift+.` and `Mod+Shift+,` change the size.

`paste` decides what happens to the colors and fonts of pasted text. `map` picks the nearest one of the editor, `keep` leaves them and `drop` removes them. Markdown cannot hold colors, sizes or fonts.

## Equations

The editor stores TeX and shows its source. To draw it, bring a renderer such as [KaTeX](https://katex.org):

```tsx
import { Editor } from "@muharrir/react";
import katex from "katex";
import "katex/dist/katex.min.css";

const render = (latex: string, display: boolean, target: HTMLElement) => {
  katex.render(latex, target, { displayMode: display, throwOnError: false });
  return true;
};

const features = { math: { render } };

export const Page = () => <Editor preset="blocks" features={features} />;
```

KaTeX is large. To load it only when needed, return `false` until it is there, then call `document.dispatchEvent(new Event("muharrir:math-ready"))`.

## Links between notes, tags and due dates

Three features are off in every preset, because they only make sense in an app with notes:

- `noteLink`: people type `[[` to link to another note. Give the editor a `mentions.notes` list to search.
- `tag`: `#name` in the text becomes a tag that people can open.
- `due`: `@tomorrow` or `@tue 5pm` in a task sets a due date. It reads English and Arabic.

<!-- host:
declare const openTag: (name: string) => void;
declare const openNote: (id: string) => void;
-->
```tsx
import { Editor } from "@muharrir/react";

const features = {
  tag: { open: (name: string) => openTag(name) },
  noteLink: { open: ({ noteId }: { noteId: string }) => openNote(noteId) },
  due: true,
};

export const Page = () => <Editor preset="blocks" features={features} />;
```

## Read only, comments only, locked

```tsx
import { Editor } from "@muharrir/react";

<Editor mode="readOnly" />;
```

<!-- demo: readonly -->

| Mode | What people can do |
| --- | --- |
| `edit` | Everything |
| `readOnly` | Read, select and copy |
| `commentOnly` | Read and comment |
| `checkOnly` | Read and tick tasks |
| `locked` | Read. For a document that is closed for now |

Modes guide the person at the screen. Your server must still check who may save. See [Security](security.md).

## More about single features

- [Tables](tables.md)
- [Media, uploads and embeds](media.md)
- [Comments](comments.md)
- [Databases](databases.md)
- [Your own block](custom-block.md)
