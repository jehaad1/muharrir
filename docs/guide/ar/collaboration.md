# العمل معا

يستطيع عدة أشخاص الكتابة في مستند واحد في نفس الوقت. يرى كل منهم مؤشرات الآخرين، ولا يلغي التراجع إلا تغييراتك أنت.

<!-- demo: collab -->

هناك طريقتان للاتصال. استخدم Yjs إذا كان عندك خادم Yjs أو تريد العمل بلا اتصال لمدة طويلة. واستخدم الخطوات (steps) إذا كان خادمك يستطيع حفظ قائمة مرتبة من التغييرات.

## عبر Yjs

ثبّت `yjs` بنفس الإصدار الذي تعتمد عليه `@muharrir/collab`، ومعها الحزمة التي تتصل بخادمك. نسختان من Yjs في تطبيق واحد لا تعملان معا، ويخبرك `npm ls yjs` إن كان عندك نسختان.

<!-- host:
import type { ConvexSyncOptions, YProviderLike } from "@muharrir/collab";
import type { JSONObject, KeyValueStore, OtTransport, UserRef } from "@muharrir/core";
import type * as YDoc from "yjs";
declare const ydoc: YDoc.Doc;
declare const provider: YProviderLike;
declare const me: UserRef;
declare const createdHere: boolean;
declare const template: JSONObject;
declare const transport: OtTransport;
declare const api: ConvexSyncOptions["api"];
declare const store: KeyValueStore;
declare const docId: string;
-->
```tsx
import { yjsSync } from "@muharrir/collab";
import { Editor, SyncStatusIndicator } from "@muharrir/react";
import * as Y from "yjs";

const doc = new Y.Doc();
const sync = yjsSync({ doc, provider, user: me });

export const Page = () => (
  <Editor preset="blocks" sync={sync}>
    <SyncStatusIndicator />
  </Editor>
);
```

المتغير `provider` هو الاتصال من مكتبة Yjs التي تستخدمها، مثل y-websocket أو Hocuspocus. وفي `user` قيمة `id` و`name`، و`color` للمؤشر إن أردت.

كل adapter لمحرر واحد. أنشئ واحدا جديدا لكل مستند.

### ابدأ مستندا جديدا

لا تمرر `content` مع `sync`. إذا فتح شخصان مستندا فارغا فسيضيف كل منهما النص. دع من أنشأ المستند يملؤه:

```ts
import { yjsSync } from "@muharrir/collab";

const sync = yjsSync({
  doc: ydoc,
  provider,
  user: me,
  seed: { creator: createdHere, content: () => template },
});
```

### العمل بلا اتصال

```ts
import { yjsStorePersistence, yjsSync } from "@muharrir/collab";

const sync = yjsSync({
  doc: ydoc,
  provider,
  user: me,
  persistence: yjsStorePersistence(store, `doc:${docId}`),
});
```

المتغير `store` مخزن مفاتيح وقيم مثل `indexedDbKeyValue({ name: "my-app" })`. وما يكتب بلا اتصال يرسل عندما يعود.

## عبر خادمك

ترسل `openOtSync` خطوات صغيرة. يرتبها خادمك ويمررها إلى البقية:

```ts
import { createEditor, openOtSync } from "@muharrir/core";

const sync = await openOtSync({ transport, user: me });
const editor = createEditor({ preset: "blocks", sync, content: sync.initial });
```

هنا `content: sync.initial` صحيح، لأنه جاء من الخادم.

ولمن يستخدم Convex اتصال جاهز. مرر له دوالك:

```ts
import { convexSync } from "@muharrir/collab";

const sync = await convexSync({ api, schema: { preset: "blocks" }, user: me });
```

هذا مختبر على نموذج من الخادم، ولم يشغّل على Convex حقيقي.

## اعرض حالة الاتصال

يبين `<SyncStatusIndicator>` هل وصلت التغييرات إلى الخادم. ولعرض من عندك يعيد `useSyncStatus` إحدى القيم `idle` أو `connecting` أو `synced` أو `syncing` أو `offline` أو `error`.

إذا رفض الخادم شخصا، يصبح المحرر للقراءة فقط ويحتفظ بالنص الذي لم يرسل حتى ينسخه.

## ما يجب أن تعرفه

- التحرير المشترك يحفظ التغييرات بنفسه. ويتوقف الخيار `journal` ما دام `sync` موجودا.
- الخادم يقرر من يقرأ ومن يكتب، لكل اتصال. راجع [الأمان](security.md).
- يجب أن تكون نفس المزايا مشغلة عند الجميع. ومن كان إصداره أقدم من غيره يصبح محرره للقراءة فقط.
- احفظ نسخة JSON من المستند من وقت لآخر، للبحث والتصدير و[الإصدارات](versions.md).

تعمل [التعليقات](comments.md) مع التحرير المشترك وبدونه.
