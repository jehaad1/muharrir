# Toolbar and menus

You choose what the toolbar and menus offer, add your own items, and can replace any of them with your own component.

<!-- demo: styling -->

## The toolbar

Pass a list to choose the buttons and their order. `"|"` is a separator:

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="article" toolbar={["heading", "|", "bold", "italic", "link", "|", "bulletList", "undo"]} />;
```

`toolbar={true}` shows the standard one and `toolbar={false}` hides it. The built-in names are:

- Text: `bold`, `italic`, `underline`, `strike`, `code`, `highlight`, `subscript`, `superscript`, `link`, `clearFormatting`
- Style: `heading`, `textColor`, `fontSize`, `fontFamily`, `highlightColor`
- Blocks: `bulletList`, `orderedList`, `taskList`, `blockquote`, `codeBlock`, `divider`
- Other: `comment`, `undo`, `redo`

A button whose feature is off does not appear. On a narrow editor the last buttons move into a menu. On a touch screen a toolbar at the bottom takes the place of this one.

## Your own button

Put an object in the list:

```tsx
import { Editor, type ToolbarCustomItem } from "@muharrir/react";

const today: ToolbarCustomItem = {
  id: "today",
  label: "Insert today's date",
  icon: "sparkles",
  run: (editor) => editor.commands.insertText(new Date().toLocaleDateString()),
};

export const Page = () => <Editor toolbar={["bold", "italic", "|", today]} />;
```

`glyph` takes your own drawing in place of `icon`. `pressed` and `can` tell the button when it is on and when it works. `label` is what people hear and see in the tooltip, so write it in their language.

Keep these objects outside the component, or memoize them.

## The slash menu

```tsx
import { Editor, type HostBlockItem } from "@muharrir/react";

const signature: HostBlockItem = {
  id: "signature",
  title: "Signature",
  icon: "sparkles",
  group: "text",
  keywords: ["sign", "name"],
  run: (editor) => editor.commands.insertText("Ada Lovelace"),
};

const ui = { slash: { add: [signature], remove: ["toc"], order: ["lists", "text"] as const } };

export const Page = () => <Editor preset="blocks" ui={ui} />;
```

`order` puts groups first. The groups are `text`, `lists`, `media`, `page` and `data`. What you add here also appears in the command palette.

## The block menu, the selection menu and the palette

<!-- host:
declare const share: (blockId: string) => void;
declare const publish: () => void;
-->
```tsx
import { Editor, type EditorUI } from "@muharrir/react";

const ui: EditorUI = {
  blockMenu: {
    add: [{ id: "share", label: "Share this block", run: (blockId) => share(blockId) }],
    remove: ["m-lang"],
  },
  bubble: { items: ["bold", "italic", "link"] },
  palette: { add: [{ id: "publish", label: "Publish", group: "custom", run: publish }] },
};

export const Page = () => <Editor preset="blocks" ui={ui} />;
```

- `blockMenu` opens from the handle beside a block.
- `bubble` appears over selected text. `bubble={false}` on the editor turns it off.
- `palette` opens with `Mod+Alt+K`.

## People and pages after `@`

<!-- host:
declare const people: (query: string, signal: AbortSignal) => Promise<{ id: string; label: string }[]>;
-->
```tsx
import { Editor } from "@muharrir/react";

const mentions = { users: { search: (query: string, { signal }: { signal: AbortSignal }) => people(query, signal) } };

export const Page = () => <Editor preset="blocks" mentions={mentions} />;
```

`users` and `pages` are separate lists. The document keeps the id and the name. Dates and emoji work without a list.

## Something of yours around the text

`slots` puts your own content inside the frame:

```tsx
import { Button, Editor } from "@muharrir/react";

<Editor
  slots={{
    header: <h2>Weekly notes</h2>,
    footer: (editor) => <Button onClick={() => editor.commands.undo()}>Undo</Button>,
  }}
/>;
```

The slots are `header`, `beforeContent`, `afterContent` and `footer`.

## Replace a whole part

`components` puts your component where the built-in one would be. It reads the editor with hooks:

```tsx
import { Editor, useCounts, useEditorContext } from "@muharrir/react";

function Counts() {
  const { editor } = useEditorContext();
  const { words } = useCounts(editor);
  return <p role="status">{editor.t.number(words)} words</p>;
}

const components = { StatusBar: Counts };

export const Page = () => <Editor statusBar components={components} />;
```

You can replace `Toolbar`, `StatusBar`, `FindBar`, `BubbleToolbar`, `MobileToolbar`, `SlashMenu`, `BlockHandle`, `BlockMenu`, `TableControls`, `MediaControls`, `CommandPalette` and `ShortcutsDialog`.

## Build the whole interface

Use the parts on their own when the layout is yours:

```tsx
import { EditorContent, EditorProvider, useActiveState, useCreateEditor, useEditor } from "@muharrir/react";

function BoldButton() {
  const editor = useEditor();
  const on = useActiveState().marks.includes("bold");
  return (
    <button type="button" aria-pressed={on} onClick={() => editor.commands.toggleBold()}>
      Bold
    </button>
  );
}

export function Page() {
  const editor = useCreateEditor({ preset: "article" });
  return (
    <EditorProvider editor={editor}>
      <BoldButton />
      <EditorContent editor={editor} />
    </EditorProvider>
  );
}
```

`useEditorState(editor, selector)` reads anything else and renders again only when the answer changes.

## Next

- [Make it yours](../recipes/customize.md) has one short example of each kind of change
- [Your own block](custom-block.md)
- [Keyboard](keyboard.md)
