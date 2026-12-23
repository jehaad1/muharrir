# لوحة المفاتيح

كل شيء في المحرر يعمل بلا فأرة. في هذه الصفحة أكثر المفاتيح استخداما، وكيف تضيف مفاتيحك، وكيف تعرف ما يفعله مفتاح.

## أكثر المفاتيح فائدة

المفتاح `Mod` هو `⌘` على Mac و`Ctrl` على غيره.

| المفاتيح | ما تفعله |
| --- | --- |
| `/` | إدراج كتلة |
| `Mod+Alt+K` | البحث في كل الأوامر |
| `Mod+Alt+H` | عرض كل الاختصارات |
| `Mod+F` | البحث والاستبدال |
| `Mod+Shift+↑` أو `↓` | نقل الكتلة |
| `Mod+D` | تكرار الكتلة |
| `Mod+A` | تحديد الكتلة ثم المستند كله |
| `Esc` | إغلاق القائمة ثم تحديد الكتلة |
| `Esc` ثم `Tab` | الخروج من المحرر |

البقية في [كل الاختصارات](../../generated/reference/shortcuts.md). ويستطيع الناس كتابة Markdown أيضا: `# ` تصنع عنوانا، و`- ` قائمة، و`[] ` مهمة، و`> ` اقتباسا.

## المفتاح Tab

في محررات الكتل يزيد `Tab` المسافة البادئة، فالخروج لمن يستخدم لوحة المفاتيح وحدها هو `Esc` ثم `Tab`. إذا كانت صفحتك نموذجا ويجب أن ينقل `Tab` دائما إلى الحقل التالي، فغيّر ذلك:

```tsx
import { Editor } from "@muharrir/react";

<Editor features={{ behaviors: { tabMode: "focus" } }} />;
```

داخل القوائم والجداول يحتفظ `Tab` بوظيفته.

## أضف اختصارا

إضافة صغيرة تربط مفتاحا بأمر من عندك:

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

اكتب المفاتيح بشرطة: `Mod-Alt-s`. إذا كان لنفس المفتاح اختصار مدمج فهو الذي يعمل، إلا إذا رفعت `priority`.

بعض المفاتيح لا تصل إلى الصفحة أبدا لأن المتصفح يحتفظ بها: `Mod+T` و`Mod+N` و`Mod+W` و`Mod+Q` و`Mod+L` و`Mod+R`.

## البحث

يفتح `Mod+F` شريط البحث الخاص بالمحرر ما دام المؤشر داخل النص. لتترك المفتاح للمتصفح:

```tsx
import { Editor } from "@muharrir/react";

<Editor findShortcut="native" />;
```

تفتح القيمة `both` الاثنين معا. بحث المتصفح لا يرى النص داخل قسم مطوي، وبحث المحرر يراه. راجع [البحث](search.md).

## ماذا يفعل هذا المفتاح؟

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
console.log(editor.diagnostics.explainKey({ key: "k", metaKey: true, altKey: true }));
```

يذكر كل قاعدة نظرت في المفتاح، والقاعدة التي أخذته.
