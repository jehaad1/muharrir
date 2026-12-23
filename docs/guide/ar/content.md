# المحتوى: الفتح والقراءة والتغيير

المستند JSON عادي. هذه الصفحة تبين كيف تفتحه، وتقرأه بصيغ أخرى، وتغيره من الكود.

<!-- demo: blocks -->

## الصيغة

خزّن الـ JSON كما هو. يحمل المستند رقم صيغته في `schemaVersion`، فيفتح المستند القديم في محرر أحدث. وأدوات `build` تصنع مستندا من الكود:

<!-- host:
import type { JSONObject, MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const nextDoc: JSONObject;
declare const markdown: string;
-->
```ts
import { build } from "@muharrir/core";

const doc = build.doc(
  build.h(1, build.text("Plan")),
  build.p(build.text("Ship it "), build.text("today", build.mark("bold"))),
);
```

يفحص المحرر كل مستند عند فتحه. يزيل الأجزاء المجهولة أو غير الآمنة، ويخبرك `onLoadIssues` بما تغير.

## القراءة

```ts
editor.getJSON();
editor.getHTML();
editor.getText();
const { output, report } = editor.getMarkdown();
```

لا يتسع Markdown لكل شيء. يذكر `report` ما ضاع، فلا يختفي شيء بصمت.

هذه الدوال تمر على المستند كله. استدعها عند الحفظ أو التصدير، لا مع كل ضغطة مفتاح. وفي `onChange` تجد نفس الدوال على التغيير نفسه، وهناك يعيد `change.getMarkdown()` النص وحده.

## استبدال المستند

```ts
editor.setContent(nextDoc);                                   // a new document: undo history is cleared
editor.setContent(nextDoc, { keepHistory: true });            // the same document: people can undo it
editor.setContent("# Title", { contentType: "markdown" });
```

يفحص `setContent` ما تعطيه كما يحدث عند الفتح. ولا يستدعي `onChange` إلا إذا مررت `emit: true`.

## تغيير الكتل

لكل كتلة معرّف (id) ثابت. استخدم المعرّفات لا المواضع:

```ts
const first = editor.blocks.list()[0];
if (first) editor.blocks.update(first.id, { attrs: { textAlign: "center" } });
editor.blocks.insert({ type: "paragraph", text: "The end" }, { endOf: "doc" });
```

في `blocks` أيضا `move` و`duplicate` و`remove` و`sort` و`turnInto`. كل استدعاء خطوة تراجع واحدة.

## تغيير التحديد

الأوامر تفعل ما يفعله شريط الأدوات:

```ts
editor.commands.toggleBold();
editor.commands.toggleHeading({ level: 2 });
if (editor.can().undo()) editor.commands.undo();
```

يعيد الأمر `false` إذا لم يستطع أن ينفذ، مثلا في محرر للقراءة فقط.

## متابعة التغييرات

```ts
const stop = editor.on("change", (change) => console.log(change.source, change.version));
stop();
```

يخبرك `change.source` من أين جاء التغيير، فتستطيع تجاهل ما وصل من أشخاص آخرين.

## التحويل على الخادم

لمحرك المحتوى نفس قواعد المحرر، ويعمل في Node مباشرة:

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
const { json } = engine.load(markdown, "markdown");
const html = engine.toHTML(json);
```

قراءة HTML هي الحالة الوحيدة التي تحتاج DOM. في Node مرر `document` من jsdom كما في [الانتقال إلى محرر](migrate.md).

## التالي

- [الحفظ والاستعادة](saving.md)
- [الاستيراد والتصدير](import-export.md) لملفات Word وExcel وCSV
- [الأمان](security.md) لما يجب أن يفحصه خادمك
