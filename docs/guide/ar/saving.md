# الحفظ والاستعادة

يعطيك `onChange` المستند بعد كل توقف عن الكتابة. بقية هذه الصفحة تضيف ما يحتاجه تطبيق حقيقي: إعادة المحاولة، والاستعادة بعد الانهيار، وأكثر من تبويب.

## أبسط حفظ

<!-- host:
import type { DocumentStore, MuharrirEditor, Uploader } from "@muharrir/core";
import type { JSONObject } from "@muharrir/core";
declare const doc: JSONObject;
declare const docId: string;
declare const save: (doc: JSONObject) => Promise<void>;
declare const editor: MuharrirEditor;
declare const uploader: Uploader;
declare const remoteStore: DocumentStore;
declare const showConflicts: (conflicts: readonly unknown[]) => void;
-->
```tsx
import { Editor } from "@muharrir/react";

<Editor content={doc} change={{ idleMs: 800 }} onChange={(change) => void save(change.getJSON())} />;
```

قيمة `idleMs` هي مدة التوقف قبل تشغيل `onChange`. و`maxWaitMs` أطول انتظار ما دام الشخص يكتب. القيم الافتراضية 400 مللي ثانية و5 ثوان.

## أعد المحاولة، واحفظ قبل إغلاق الصفحة

يحتفظ طابور الحفظ بآخر نسخة من المستند، ويرسل طلبا واحدا في كل مرة، ويعيد المحاولة إذا فشلت الشبكة:

```tsx
import { createSaveQueue, flushOnPageHide, type JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useEffect, useMemo } from "react";

export function Page({ id, initial }: { id: string; initial: JSONObject }) {
  const queue = useMemo(
    () =>
      createSaveQueue<JSONObject>({
        save: async (next, { saveId, signal }) => {
          const res = await fetch(`/api/docs/${id}`, {
            method: "PUT",
            headers: { "content-type": "application/json", "idempotency-key": saveId },
            body: JSON.stringify(next),
            signal,
          });
          if (!res.ok) throw new Error(`Save failed: ${res.status}`);
        },
      }),
    [id],
  );
  useEffect(() => flushOnPageHide(queue, window, document), [queue]);
  return (
    <Editor
      documentKey={id}
      content={initial}
      onChange={(change) => queue.push(change.getJSON(), change.version)}
    />
  );
}
```

- إذا رمت `save` خطأ أعيدت المحاولة، ويطول الانتظار في كل مرة.
- يبقى `saveId` كما هو عند إعادة نفس الحفظ. يستطيع خادمك أن يتجاهل به النسخة الثانية.
- قيمة `queue.status` هي `idle` أو `saving` أو `saved` أو `error` أو `offline` أو `conflict`. اعرضها للناس.
- إذا سبقك شخص آخر بالحفظ، فأعد `{ conflict: theirDocument }`. يتوقف الطابور حتى تستدعي `resolveConflict()`.

## الاستعادة بعد الانهيار

يحتفظ السجل (journal) بما لم يحفظ داخل المتصفح. وعندما تفتح الصفحة من جديد يعرض المحرر استعادته:

```tsx
import { indexedDbKeyValue } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const store = indexedDbKeyValue({ name: "my-app" });

export const Page = () => (
  <Editor content={doc} journal={{ store, docId }} onChange={(change) => void save(change.getJSON())} />
);
```

استدع `editor.markSaved(version)` عندما تصل نسخة إلى خادمك، حتى يعرف المحرر ما بقي بلا حفظ. و`editor.dirty` يخبرك بنفس الشيء.

يتوقف السجل عند تشغيل التحرير المشترك، لأن طبقة المزامنة تحفظ التغييرات. ويخزّن النص على الجهاز كما هو. إذا كان الجهاز مشتركا، فلف المخزن بـ `encrypted` أو اترك السجل متوقفا.

## عندما تكون على الخادم نسخة أحدث

إذا تغير المستند في مكان آخر والشخص ما زال يكتب، فادمج النسختين كتلة كتلة:

```ts
import { reconcileRemote } from "@muharrir/core";

const loaded = await remoteStore.load(docId);
let base = loaded?.json;
remoteStore.subscribe?.(docId, (remote) => {
  if (base) {
    const result = reconcileRemote(editor, base, remote.json);
    if (result.conflicts.length > 0) showConflicts(result.conflicts);
  }
  base = remote.json;
});
```

المتغير `base` هو النسخة التي بدأ منها الطرفان. الدمج السليم خطوة تراجع واحدة. وإذا غيّر الطرفان نفس الكتلة فلن يطبق شيء، وتجد النسختين في `conflicts`.

إذا كان أشخاص كثيرون يكتبون في نفس المستند في نفس الوقت، فاستخدم [التحرير المشترك](collaboration.md) بدلا من هذا.

## عدة تبويبات ومستندات كبيرة جدا

كل غلاف من هذه يضيف شيئا واحدا إلى مخزن المستندات عندك:

```ts
import {
  chunkedDocumentStore,
  createWriterElection,
  leaderDocumentStore,
  verifiedDocumentStore,
} from "@muharrir/core";

const name = `my-app:writer:${docId}`;
const store = verifiedDocumentStore(
  leaderDocumentStore(
    chunkedDocumentStore(remoteStore, { maxChunkChars: 800_000 }),
    createWriterElection({ name }),
    { name },
  ),
);
```

- يقسم `chunkedDocumentStore` المستند الأكبر من سجل واحد في قاعدة بياناتك.
- يجعل `leaderDocumentStore` تبويبا واحدا يكتب. ترسل بقية التبويبات حفظها إليه، ويحل غيره مكانه إذا أغلق.
- يقارن `verifiedDocumentStore` بصمة المستند بعد كل حفظ، فيظهر الحفظ التالف كخطأ فورا لا كمفاجأة لاحقة.

في `DocumentStore` دالتان: `load` و`save`، ويمكن أن تكون فيه `subscribe`. وللتجربة استخدم `memoryDocumentStore()`.

## ملفات تكمل رفعها بعد إعادة التحميل

```tsx
import { indexedDbBlobStore } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const files = indexedDbBlobStore({ name: `uploads:${docId}` });

export const Page = () => <Editor uploader={uploader} uploads={{ persist: { store: files } }} />;
```

الملف الذي كان يرفع عند إغلاق الصفحة يبدأ من جديد. والملف الأكبر من 25 ميجابايت لا يحتفظ به، ويطلب مكانه في المستند اختيار الملف مرة أخرى.

## التالي

- [سجل الإصدارات](versions.md)
- [المسودات والمحررات المتداخلة](../../recipes/drafts-and-nested.md) لصناديق رد تتذكر نصها
- [الأمان](security.md) لما يفحصه الخادم مع كل حفظ
