# الانتقال إلى محرر

أحضر المستندات التي لديك. يقرأ محرر كتل BlockNote وصيغة TipTap JSON وHTML وMarkdown، ويخبرك بما لم يستطع الاحتفاظ به.

حوّل نسخة أولا، واقرأ الملاحظات قبل أن تحفظ شيئا فوق الأصل.

## من BlockNote

تحوّل `importBlockNote` كتل BlockNote المخزنة إلى مستند محرر. تمررها بنفسك، لأن أغلب التطبيقات لا تحتاجها في حزمتها:

<!-- host: declare const blocks: readonly unknown[]; -->
```tsx
import { importBlockNote } from "@muharrir/core";
import { Editor } from "@muharrir/react";

<Editor
  content={blocks}
  contentType="blocknote"
  importers={{ blocknote: importBlockNote }}
  onLoadIssues={(issues) => console.table(issues)}
/>;
```

## من TipTap أو ProseMirror

الصيغة هي TipTap JSON، فأغلب المستندات تفتح كما هي. مرر الـ JSON في `content`.

إذا وجد المحرر عنصرا لا يعرفه ذكره في `onLoadIssues`. وإذا كان من عناصرك أنت، فاكتب ميزة تضيف عنصرا بنفس الاسم. راجع [كتلة من صنعك](custom-block.md).

## من HTML أو Markdown

```tsx
import { Editor } from "@muharrir/react";

<Editor content="# Notes" contentType="markdown" />;
```

قيمة `contentType` هي `html` أو `markdown` أو `text` أو `json`. والافتراضي `json`.

## حوّل كل المستندات دفعة واحدة

إذا كان لديك جدول كامل من المستندات، فاستخدم محرك المحتوى في سكربت:

<!-- host:
declare const rows: readonly { id: string; html: string }[];
declare const store: (id: string, json: object) => Promise<void>;
declare const window: { document: Document };
-->
```ts
import { createContentEngine } from "@muharrir/core";

// In Node: const { window } = new JSDOM(""); from the package jsdom
const engine = createContentEngine({ preset: "blocks", document: window.document });
for (const row of rows) {
  const { json, issues } = engine.load(row.html, "html");
  if (issues.length > 0) console.warn(row.id, issues);
  await store(row.id, json);
}
```

قراءة HTML وحدها تحتاج `document`. أما JSON وMarkdown والنص فتقرأ في Node مباشرة.

## بين إصدارات محرر

يحفظ المستند رقم صيغته في `schemaVersion`. القديم يحدّث عند فتحه. والمستند المكتوب بإصدار أحدث يفتح للقراءة فقط، حتى لا يفسده تطبيق قديم. الخيار `allowNewer` يغير ذلك.
