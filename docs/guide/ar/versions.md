# سجل الإصدارات

يستطيع الناس تسمية إصدار، ورؤية ما تغير بعده، والعودة إليه. أنت توفر مكان التخزين، واللوحة تفعل الباقي.

<!-- demo: versions -->

## أضف اللوحة

```tsx
import { createMemoryVersionStore } from "@muharrir/core";
import { Editor, VersionHistory } from "@muharrir/react";

const versions = createMemoryVersionStore();

export const Page = () => (
  <Editor preset="article">
    <VersionHistory store={versions} authorId="ada" />
  </Editor>
);
```

المخزن المؤقت في الذاكرة للتجربة، ويفرغ بعد إعادة التحميل.

- تعرض القائمة الأحدث أولا.
- اختيار إصدار يعرض الكتل التي أضيفت أو حذفت أو نقلت أو تغيرت، مع تعليم الكلمات المتغيرة.
- الاستعادة تحفظ النص الحالي أولا باسم "قبل الاستعادة"، ثم تعود في خطوة تراجع واحدة. لا يضيع شيء.
- تحول `users` معرّف الكاتب إلى اسم.

## خزّن الإصدارات على خادمك

في مخزن الإصدارات ثلاث دوال، ومعها `delete` إذا كان الناس يستطيعون حذف الإصدارات:

<!-- host:
declare const http: { get<T>(path: string): Promise<T>; post<T>(path: string, body: unknown): Promise<T> };
-->
```ts
import type { DocVersion, VersionStore } from "@muharrir/core";

export const versionsOf = (docId: string): VersionStore => ({
  list: () => http.get<DocVersion[]>(`/api/docs/${docId}/versions`),
  get: (id) => http.get<DocVersion | null>(`/api/docs/${docId}/versions/${id}`),
  save: (input) => http.post<DocVersion>(`/api/docs/${docId}/versions`, input),
});
```

يحدد الخادم المعرّف والوقت والكاتب. وتصنع `docHash(json)` من `@muharrir/core` قيمة `hash` للإصدار.

## احفظ إصدارا من الكود

لا يوجد مؤقت في الداخل. أنت تقرر متى يستحق الإصدار الحفظ، مثلا مرة كل ساعة أو قبل استيراد:

<!-- host:
import type { MuharrirEditor, VersionStore } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const versions: VersionStore;
-->
```ts
import { restoreVersion, saveVersion } from "@muharrir/core";

const saved = await saveVersion(editor, versions, { label: "Before the import", authorId: "ada" });
await restoreVersion(editor, versions, saved.id);
```

## قارن مستندين

لا تحتاج `diffDocs` محررا، فتعمل على الخادم أيضا:

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const before: JSONObject;
declare const after: JSONObject;
-->
```ts
import { diffDocs } from "@muharrir/core";

const diff = diffDocs(before, after);
console.log(diff);
```

تقارن اللوحة الإصدار بالمستند الحالي. لا تقارن إصدارين قديمين، وتستعيد المستند كله لا كتلة واحدة.
