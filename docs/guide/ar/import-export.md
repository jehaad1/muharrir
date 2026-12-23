# الاستيراد والتصدير

تأتي المستندات من Word وExcel وCSV وHTML وMarkdown، وتخرج إليها أيضا.

<!-- demo: markdown -->

| الصيغة | استيراد | تصدير | الحزمة |
| --- | --- | --- | --- |
| JSON | نعم | نعم | `@muharrir/core` |
| HTML | نعم | نعم | `@muharrir/core` |
| Markdown | نعم | نعم | `@muharrir/core` |
| Word (`.docx`) | نعم | نعم | `@muharrir/export` |
| Excel (`.xlsx`) وCSV | نعم | نعم، للجداول | `@muharrir/export` |
| PDF | لا | من أمر الطباعة في المتصفح | |

صيغة JSON تحتفظ بكل شيء. لكل صيغة أخرى حدود، وتعيد كل دالة تقريرا بما لم تستطع الاحتفاظ به.

## Word

<!-- host:
import type { JSONObject, MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const table: JSONObject;
declare const file: File;
declare const doc: JSONObject;
-->
```ts
import { fromDocx, toDocx } from "@muharrir/export";

const { bytes, report } = toDocx(editor.getJSON(), { title: "Plan" });

const imported = await fromDocx(new Uint8Array(await file.arrayBuffer()));
editor.setContent(imported.json);
```

الملف نفسه في `bytes`. ضعه في `Blob` لتقدمه للتنزيل.

تصل الصور في `imported.assets`. ارفعها، ثم ضع عناوينها الجديدة في المستند.

## الجداول

```ts
import { csvToTable, tableToCsv } from "@muharrir/export";

const csv = tableToCsv(table);
const back = csvToTable("name,age\nAda,36");
```

تفعل `tableToXlsx` و`fromXlsx` نفس الشيء مع Excel. الخلايا التي تشبه معادلة تؤمّن عند التصدير، حتى لا يشغلها برنامج الجداول.

## HTML وMarkdown

تعطيك `editor.getHTML()` و`editor.getMarkdown()` المستند المفتوح. وبلا محرر استخدم محرك المحتوى:

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
const { json } = engine.load(doc);
const html = engine.toHTML(json);
const { output, report } = engine.toMarkdown(json);
```

تفحص `load` المستند وتحدّث القديم منه. لا تتجاوزها مع مستند أرسله شخص آخر، لأن `toHTML` تفحص مرة أخرى و`toMarkdown` لا تفحص.

يفقد Markdown العادي الألوان ومعرّفات الكتل وأشياء قليلة أخرى، وتجدها في `report.losses`.

## ملفات تعود كما كانت تماما

أحيانا تريد HTML أو Markdown يقرؤه الناس، ويفتح من جديد بلا أي نقص. يستطيع كلاهما أن يحمل المستند في داخله:

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
const markdown = engine.toMarkdown(doc, { sidecar: true }).output;
const page = engine.toHTMLLossless(doc);
const { json, exact } = engine.fromHTMLLossless(page);
```

تكون `exact` بقيمة `false` إذا عدّل أحد الملف. عندها يقرأ مثل أي HTML آخر.

## اللصق

ينظف المحرر أولا ما يلصق من Word وGoogle Docs وNotion وصفحات الويب وبرامج الجداول. تبقى البنية ويذهب التنسيق الغريب. الخيار `paste` يغير القواعد:

```tsx
import { Editor } from "@muharrir/react";

<Editor paste={{ colors: "drop", remoteImages: "drop", lineBreaks: "paragraph" }} />;
```

- قيمة `colors` و`fonts` هي `map` أو `keep` أو `drop`. تختار `map` أقرب لون في المحرر.
- يترك `remoteImages: "drop"` الصور التي تشير إلى مواقع أخرى.
- يبقي `markdown: "never"` نص Markdown الملصق كما هو.
