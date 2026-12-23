# ابدأ من هنا

محرر (Muharrir) محرر نصوص غني لتطبيقات React. نفس المحرر يصلح لصندوق تعليق صغير، ولصفحة من الكتل، ولمستند طويل، وصيغة البيانات واحدة فيها كلها.

<!-- demo: blocks -->

## التثبيت

تحتاج ثلاث حزم: `@muharrir/core` و`@muharrir/react` و`@muharrir/styles`. تعمل مع React 18.3 و19. صفحة [التثبيت](install.md) تشرح كيف تضيفها إلى تطبيقك.

## أول محرر لك

```tsx
"use client";
import "@muharrir/styles/muharrir.css";
import type { JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";

export function Page({ initial, save }: { initial?: JSONObject; save(doc: JSONObject): void }) {
  return (
    <Editor
      preset="blocks"
      {...(initial ? { content: initial } : {})}
      onChange={(change) => save(change.getJSON())}
    />
  );
}
```

- يقرأ المحرر `content` مرة واحدة عند إنشائه. لفتح مستند آخر غيّر `documentKey`.
- ينتظر `onChange` حتى يتوقف الشخص عن الكتابة لحظة. اطلب منه JSON أو HTML أو Markdown أو نصا عاديا. لا يحدث أي تحويل قبل أن تطلبه.
- استورد ملف الأنماط مرة واحدة في التطبيق.

اكتب `/` لإدراج كتلة، وحدد نصا لتنسيقه.

## اختر إعدادا جاهزا

الإعداد الجاهز (preset) مجموعة مزايا تناسب مهمة واحدة.

| الإعداد | يناسب | ما فيه |
| --- | --- | --- |
| `inline` | العناوين والأسماء | سطر واحد مع التنسيق والروابط |
| `mini` | الملاحظات القصيرة | التنسيق والروابط |
| `chat` | صناديق الرسائل | يضيف الاقتباس والقوائم والكود والإشارات والإيموجي |
| `comment` | التعليقات | يضيف قوائم المهام والتمييز |
| `article` | الكتابة الطويلة | يضيف العناوين والتنبيهات والمعادلات والصور والتضمين |
| `blocks` | صفحات الكتل | يضيف الجداول والأقسام القابلة للطي والأعمدة والملفات والتعليقات وفواصل الصفحات |
| `document` | مستندات تشبه Word | مثل `blocks` بلا أقسام قابلة للطي ولا أعمدة، مع نوع الخط وحجمه |

يمكنك إضافة مزايا أو إزالتها في أي إعداد. [قواعد البيانات](databases.md) مثلا متوقفة حتى تطلبها. راجع [المزايا](features.md).

المستند الذي كتب في إعداد صغير يفتح في إعداد أكبر بلا تحويل. فالتعليق اليوم يمكن أن يصبح صفحة غدا.

## اعرض مستندا بلا محرر

القوائم والخلاصات والصفحات المنشورة لا تحتاج محررات. استخدم `<Content>`:

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const doc: JSONObject;
-->
```tsx
import { Content } from "@muharrir/react/ssr";

export const Published = () => <Content content={doc} />;
```

يعمل في React Server Components ولا يرسل كود المحرر إلى المتصفح. راجع [العرض من الخادم](ssr.md).

## محرر صغير للمهام الصغيرة

المكوّن `<Editor>` من `@muharrir/react` يفعل كل شيء، ولذلك يحمل كل شيء. لصندوق تعليق استورد محررا صغيرا جاهزا:

```tsx
import { CommentEditor } from "@muharrir/react/profiles";

export const Reply = () => <CommentEditor placeholder="Write a reply" />;
```

صفحة [الأداء](performance.md) تشرح الأحجام وكيف تصنع خليطك الخاص.

## التالي

- [Next.js وVite وغيرهما](frameworks.md)
- [المحتوى: الفتح والقراءة والتغيير](content.md)
- [الحفظ والاستعادة](saving.md)
- [التنسيق](styling.md)
- [شريط الأدوات والقوائم](toolbar.md)
