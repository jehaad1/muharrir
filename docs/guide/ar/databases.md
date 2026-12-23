# قواعد البيانات

قاعدة البيانات كتلة تعرض صفوفا لحقولها أنواع، على شكل جدول أو لوحة أو قائمة أو معرض أو تقويم أو خط زمني أو رسم بياني. تبقى الصفوف في مخزنك، ولا يحتفظ المستند إلا بمعرّف القاعدة وطريقة عرضها.

<!-- demo: database -->

## أضف قواعد البيانات

ثبّت `@muharrir/database`، وشغّل الميزة، وأعطها adapter:

```tsx
import { DatabaseBlocks, memoryDatabaseAdapter } from "@muharrir/database";
import { Editor } from "@muharrir/react";

const adapter = memoryDatabaseAdapter();

export const Page = () => (
  <Editor preset="blocks" features={{ database: true }}>
    <DatabaseBlocks adapter={adapter} />
  </Editor>
);
```

اكتب `/database` لإنشاء واحدة. الـ adapter الذي في الذاكرة للتجربة، ويفرغ بعد إعادة التحميل.

إذا كنت تستورد ملفات أنماط منفردة بدلا من `muharrir.css`، فأضف الملفات التي تبدأ بـ `database`.

## ما يستطيعه الناس

- أنواع الحقول: نص ورقم واختيار وتاريخ وخانة تأشير ورابط وبريد وهاتف وشخص وملف وتقييم وعلاقة وتجميع ومعادلة.
- لكل عرض تصفيته وترتيبه ومجموعاته وحقوله الظاهرة.
- يمكن سحب الصفوف والبطاقات والأعمدة، وأغلب ذلك يعمل بلوحة المفاتيح.
- يمكن تصدير الجدول إلى CSV وملؤه منه.

## الـ adapter الخاص بك

يصل الـ adapter العروض ببياناتك. تعيد `schema` و`rows` مخزنا يبدأ بـ `"loading"` ويتغير مع البيانات. وبقية الدوال تعيد promise:

<!-- host:
import type { CellValue, DatabaseSchema, Row, RowPosition, SchemaOp, View } from "@muharrir/database";
declare const live: { schema(id: string, set: (schema: DatabaseSchema) => void): void; rows(id: string, set: (rows: readonly Row[], schema: DatabaseSchema) => void): void };
declare const call: <T = void>(name: string, args: object) => Promise<T>;
declare const role: "reader" | "writer";
-->
```ts
import { createStore } from "@muharrir/core";
import { type DatabaseAdapter, evaluateQuery, type RowPage, type SchemaState } from "@muharrir/database";

export const adapter: DatabaseAdapter = {
  schema(databaseId) {
    const store = createStore<SchemaState>("loading");
    live.schema(databaseId, (schema) => store.set(schema));
    return store;
  },
  rows(databaseId, query) {
    const store = createStore<RowPage | "loading">("loading");
    live.rows(databaseId, (rows, schema) =>
      store.set(evaluateQuery(rows, schema.fields, query, { now: Date.now(), locale: "en" })),
    );
    return store;
  },
  createRow: (databaseId, values, at) => call<string>("createRow", { databaseId, values, at }),
  updateRow: (rowId, patch) => call("updateRow", { rowId, patch }),
  deleteRows: (rowIds) => call("deleteRows", { rowIds }),
  moveRow: (rowId, at) => call("moveRow", { rowId, at }),
  updateSchema: (databaseId, ops) => call("updateSchema", { databaseId, ops }),
  saveView: (databaseId, view) => call("saveView", { databaseId, view }),
  deleteView: (databaseId, id) => call("deleteView", { databaseId, id }),
  can: () => role === "writer",
};
```

هذه الأدوات من `@muharrir/database` تعمل على خادمك أيضا:

- تصفي `evaluateQuery` الصفوف وترتبها وتجمعها. استخدمها للقواعد الصغيرة. وفي الكبيرة صفّ داخل قاعدة بياناتك.
- تعطي `orderBetween` الصف مكانا بين صفين، فيكتب النقل صفا واحدا.
- تطبق `applySchemaOps` تغيير الحقول على الصفوف، مثلا عندما يصبح حقل نصي رقما.

ويمكن أن يكون في الـ adapter أيضا `createDatabase` لقائمة `/`، و`duplicateDatabase`، و`restoreRows` للتراجع عن الحذف، و`titles` و`databases` للعلاقات.

تخفي `can` عناصر التحكم. وعلى خادمك أن يفحص نفس الصلاحيات في كل دالة.

## افتح صفا، وحدد المسموح

<!-- host:
import type { DatabaseAdapter } from "@muharrir/database";
declare const adapter: DatabaseAdapter;
declare const router: { push(path: string): void };
-->
```tsx
import { DatabaseBlocks } from "@muharrir/database";
import { Editor } from "@muharrir/react";

const limits = { reorderFields: false, addFields: false };

export const Page = () => (
  <Editor preset="blocks" features={{ database: true }}>
    <DatabaseBlocks
      adapter={adapter}
      capabilities={limits}
      onOpenRow={(databaseId, rowId) => router.push(`/db/${databaseId}/${rowId}`)}
    />
  </Editor>
);
```

المحرر الذي للقراءة فقط يجعل قواعد بياناته للقراءة فقط أيضا.

## العلاقات والتجميع

تربط العلاقة (relation) صفا بصفوف في قاعدة أخرى. ويعد التجميع (rollup) حقلا من تلك الصفوف أو يجمعه. يحسب الـ adapter التجميعات ويعيدها في `computed` مع كل صفحة صفوف، لأنه وحده يستطيع قراءة القاعدة الأخرى. تقوم `computeRollups` و`reverseEdits` و`backfillEdits` بالعمل. وعندما تحذف صفا فأزل معرّفه من العلاقات التي تشير إليه.

## المعادلات

```text
prop("Price") * prop("Quantity")
if(prop("Done"), "Done", dateBetween(prop("Due"), today(), "days") < 0 ? "Late" : "")
```

تسمي المعادلات الحقول بعناوينها، وإذا تغير اسم حقل تحدّث فيها. ويظهر الخطأ كقيمة مثل `#REF`، ولا يوقف الصفحة أبدا.

## في صفحة منشورة

راجع [العرض من الخادم](ssr.md). تحول `renderDatabaseHtml` الصفوف إلى HTML لا يحتاج سكربتا.

## اسأل عن البيانات

يستطيع المساعد قراءة القواعد التي تسميها، ولا يستطيع تغييرها:

<!-- host:
import type { AIProvider } from "@muharrir/ai";
declare const provider: AIProvider;
-->
```tsx
import { AIAssistant, databaseTools } from "@muharrir/ai";
import { databaseAiSource } from "@muharrir/database";

const tools = databaseTools(databaseAiSource(adapter, { databases: ["tasks"] }));

export const Assistant = () => <AIAssistant provider={provider} agent={{ tools }} />;
```

## الحدود

يقرأ استيراد CSV حتى 100,000 صف و200 عمود. والمجاميع أسفل الجدول تشمل الصفوف المحملة فقط. أما صفحة لكل صف والنماذج فتبنيها أنت.
