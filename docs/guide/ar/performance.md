# الأداء

تحتاج أغلب التطبيقات عادتين: اعرض النص بلا محرر حيث لا يكتب أحد، واستخدم محررا صغيرا للمهام الصغيرة. في هذه الصفحة الاثنتان، وما تفعله مع المستندات الطويلة جدا.

## نصوص كثيرة في صفحة واحدة

المحرر يكلف أكثر من النص بكثير. في قياساتنا أخذ 1,000 محرر نحو 1.2 ثانية و24 ميجابايت، وأخذ 1,000 `<Content>` نحو 70 مللي ثانية و0.8 ميجابايت. للخلاصات والمحادثات والقوائم استخدم `<Content>`:

<!-- host:
import type { JSONObject, KeyValueStore } from "@muharrir/core";
declare const doc: JSONObject;
declare const rows: readonly { id: string; json: JSONObject }[];
declare const save: (id: string, json: JSONObject) => void;
declare const send: (json: JSONObject) => void;
declare const store: KeyValueStore;
declare const docId: string;
-->
```tsx
import { Content } from "@muharrir/react/ssr";

export const Feed = () => rows.map((row) => <Content key={row.id} content={row.json} />);
```

وإذا كان الناس يعدلون كل واحد منها فاستخدم `LazyEditor`. شكله مثل `<Content>`، ويصبح محررا عندما ينقر الشخص أو يكتب:

```tsx
import { LazyEditor } from "@muharrir/react";

export const Notes = () =>
  rows.map((row) => (
    <LazyEditor key={row.id} label="Note" content={row.json} onCommit={(json) => save(row.id, json)} />
  ));
```

تعمل `onCommit` مرة واحدة عندما يخرج الشخص، وفقط إذا تغير شيء. والمفتاح الذي فتح المحرر يكتب فيه.

## أرسل كودا أقل

يحمل `<Editor>` من `@muharrir/react` كل المزايا، ونحو 355 كيلوبايت بعد ضغط gzip مع React. أما المحررات الصغيرة فنحو 275 كيلوبايت، لأنها بلا جداول ولا وسائط ولا قواعد بيانات:

```tsx
import { CommentEditor } from "@muharrir/react/profiles";

export const Reply = () => <CommentEditor placeholder="Write a reply" />;
```

الموجود منها `InlineEditor` و`MiniEditor` و`ChatEditor` و`CommentEditor` و`ArticleEditor` و`ChatComposer`. والمستندات واحدة، فالتعليق يفتح في المحرر الكامل لاحقا.

إذا كان في الصفحة محرر كامل وصندوق تعليق، فاستخدم الاستيراد الكامل للاثنين. الاستيراد الثاني لا يضيف إلا كودا.

### ما لا تحمله المحررات الصغيرة

تعرف الإنجليزية فقط، وليست فيها خدمات إضافية. اطلب ما تحتاجه:

```tsx
import { journalService, LOCALES, searchService } from "@muharrir/core";
import { ArticleEditor } from "@muharrir/react/profiles";

const services = { search: searchService, journal: journalService };

export const Page = () => (
  <ArticleEditor locale={LOCALES.ar} services={services} journal={{ store, docId }} />
);
```

| الخدمة | ما تفعله |
| --- | --- |
| `searchService` | البحث والاستبدال |
| `journalService` | الاستعادة بعد الانهيار |
| `agentService` | تشغيل `editor.agent` |
| `sortService` | تشغيل `blocks.sort` |

### خليط من عندك

في `@muharrir/react/lean` نفس المحرر بلا أي مزايا. تمرر أنت ما تريد:

```tsx
import { builtinFeatureList } from "@muharrir/core";
import { comment } from "@muharrir/core/profiles";
import { Editor } from "@muharrir/react/lean";

const table = builtinFeatureList.filter((feature) => feature.id === "table");
const catalogue = [...comment.catalogue, ...table];

export const Page = () => <Editor {...comment} catalogue={catalogue} features={{ table: true }} />;
```

تجلب `builtinFeatureList` كل المزايا إلى الحزمة، فهذا المثال يبين الشكل ولا يوفر شيئا. للتوفير الحقيقي خذ المزايا من الملفات الجاهزة في `@muharrir/core/profiles` أو اكتب مزاياك.

## اجعل الرسم خفيفا

- اقرأ المستند في `onChange` لا مع كل ضغطة. تمر `getJSON` و`getHTML` و`getMarkdown` على المستند كله.
- ضع `features` و`ui` و`toolbar` و`extend` خارج المكوّن، أو استخدم memo.
- لتعرض شيئا من المحرر استخدم selector. لا يعاد رسم المكوّن إلا إذا تغير الجواب:

```tsx
import { useEditor, useEditorState } from "@muharrir/react";

export function Words() {
  const words = useEditorState(useEditor(), (editor) => editor.stats().words);
  return <span>{words}</span>;
}
```

- لا تخزّن المستند في React state مع كل تغيير. هو موجود في المحرر.

## المستندات الطويلة

تبقى الكتابة سريعة حتى بضعة آلاف من الكتل. بعد ذلك يحتاج المتصفح وقتا أطول لترتيب الصفحة، فتبطؤ الكتابة. في اختباراتنا مع 5,000 كتلة ظهر الحرف على الشاشة بعد نحو 70 مللي ثانية، ومع 20,000 كتلة بعد نحو نصف ثانية. كان الجهاز يرسم بلا بطاقة رسوميات، فالغالب أن جهازك أسرع.

للنصوص الطويلة جدا:

- قسّم المستند إلى فصول أو صفحات، وافتح واحدا في كل مرة.
- أوقف ما لا تحتاجه، مثل شريط الحالة.
- ضع حدودا حتى لا يملأ لصق واحد الصفحة:

```tsx
import { Editor } from "@muharrir/react";

<Editor limits={{ maxBlocks: 10_000, maxCharacters: 500_000 }} />;
```

## قس بنفسك

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
const { readyMs, blocks, lastTransactionMs } = editor.diagnostics.metrics();
```

يكتب المحرر أيضا علامات تبدأ بـ `muharrir:` في الخط الزمني للمتصفح. راجع [المراقبة](../../recipes/observability.md).
