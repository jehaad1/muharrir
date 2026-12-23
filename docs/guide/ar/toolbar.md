# شريط الأدوات والقوائم

أنت تختار ما يعرضه شريط الأدوات والقوائم، وتضيف عناصرك، وتستطيع استبدال أي منها بمكوّن من عندك.

<!-- demo: styling -->

## شريط الأدوات

مرر قائمة لتختار الأزرار وترتيبها. العلامة `"|"` فاصل:

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="article" toolbar={["heading", "|", "bold", "italic", "link", "|", "bulletList", "undo"]} />;
```

يعرض `toolbar={true}` الشريط المعتاد، ويخفيه `toolbar={false}`. الأسماء المدمجة:

- النص: `bold` و`italic` و`underline` و`strike` و`code` و`highlight` و`subscript` و`superscript` و`link` و`clearFormatting`
- الشكل: `heading` و`textColor` و`fontSize` و`fontFamily` و`highlightColor`
- الكتل: `bulletList` و`orderedList` و`taskList` و`blockquote` و`codeBlock` و`divider`
- غيرها: `comment` و`undo` و`redo`

لا يظهر زر ميزته متوقفة. وإذا ضاق المحرر تنتقل الأزرار الأخيرة إلى قائمة. وعلى شاشة اللمس يحل شريط في الأسفل مكان هذا الشريط.

## زر من عندك

ضع كائنا داخل القائمة:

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

يأخذ `glyph` رسمك الخاص بدلا من `icon`. ويخبر `pressed` و`can` الزر متى يكون مفعلا ومتى يعمل. أما `label` فهو ما يسمعه الناس ويرونه في التلميح، فاكتبه بلغتهم.

ضع هذه الكائنات خارج المكوّن، أو استخدم memo.

## قائمة `/`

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

تضع `order` مجموعات في البداية. المجموعات هي `text` و`lists` و`media` و`page` و`data`. وما تضيفه هنا يظهر أيضا في لوحة الأوامر.

## قائمة الكتلة وقائمة التحديد ولوحة الأوامر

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

- تفتح `blockMenu` من المقبض بجانب الكتلة.
- تظهر `bubble` فوق النص المحدد. ويوقفها `bubble={false}` على المحرر.
- تفتح `palette` بالاختصار `Mod+Alt+K`.

## الأشخاص والصفحات بعد `@`

<!-- host:
declare const people: (query: string, signal: AbortSignal) => Promise<{ id: string; label: string }[]>;
-->
```tsx
import { Editor } from "@muharrir/react";

const mentions = { users: { search: (query: string, { signal }: { signal: AbortSignal }) => people(query, signal) } };

export const Page = () => <Editor preset="blocks" mentions={mentions} />;
```

الأشخاص في `users` والصفحات في `pages`، وكل منهما قائمة مستقلة. يحتفظ المستند بالمعرّف والاسم. والتواريخ والإيموجي تعمل بلا قائمة.

## شيء من عندك حول النص

تضع `slots` محتواك داخل الإطار:

```tsx
import { Button, Editor } from "@muharrir/react";

<Editor
  slots={{
    header: <h2>Weekly notes</h2>,
    footer: (editor) => <Button onClick={() => editor.commands.undo()}>Undo</Button>,
  }}
/>;
```

المواضع هي `header` و`beforeContent` و`afterContent` و`footer`.

## استبدل جزءا كاملا

تضع `components` مكوّنك في مكان الجزء المدمج، ويقرأ المحرر عبر الـ hooks:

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

تستطيع استبدال `Toolbar` و`StatusBar` و`FindBar` و`BubbleToolbar` و`MobileToolbar` و`SlashMenu` و`BlockHandle` و`BlockMenu` و`TableControls` و`MediaControls` و`CommandPalette` و`ShortcutsDialog`.

## ابن الواجهة كلها

استخدم الأجزاء منفردة إذا كان التخطيط من عندك:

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

يقرأ `useEditorState(editor, selector)` أي شيء آخر، ولا يعيد الرسم إلا إذا تغير الجواب.

## التالي

- في [خصّص المحرر](../../recipes/customize.md) مثال قصير لكل نوع من التغيير
- [كتلة من صنعك](custom-block.md)
- [لوحة المفاتيح](keyboard.md)
