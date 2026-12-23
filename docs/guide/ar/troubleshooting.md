# حل المشكلات

ابحث عما تراه، وستجد ما تفعله.

## المحرر بلا أنماط

استورد `@muharrir/styles/muharrir.css` مرة واحدة. إذا ظهرت القوائم والعناوين كنص عادي، فهناك CSS reset يغلب أنماط المحرر. استورد `muharrir.flat.css` بعد الـ reset. راجع [التعايش مع أنماط الصفحة](../../recipes/host-css.md).

## المستند لا يتغير عندما أغير `content`

يقرأ المحرر `content` عند إنشائه. غيّر `documentKey` لفتح مستند آخر، أو استدع `editor.setContent`.

## الكتابة بطيئة أو المحرر يعيد نفسه أثناء الكتابة

لا تعد قيمة `onChange` إلى `content`، ولا تغير `documentKey` مع كل render. ضع خيارات المزايا والقوائم وشريط الأدوات في ثوابت خارج المكوّن. راجع [الأداء](performance.md).

## يقول Next.js إن الـ hooks تحتاج مكوّن متصفح

اكتب `"use client"` في أول الملف الذي فيه `<Editor>`. وفي مكوّن خادم استخدم `Content` من `@muharrir/react/ssr`.

## ميزة أو لغة أو البحث والاستبدال غير موجود

أنت تستخدم محررا صغيرا من `/profiles` أو `/lean`، وهو يحمل ما يحتاجه فقط. أضف الميزة أو اللغة أو الخدمة، أو استخدم `<Editor>` من `@muharrir/react`. راجع [الأداء](performance.md).

## اختفى جزء من المستند عند فتحه

المحرر لا يملك الميزة التي يحتاجها هذا الجزء، أو أن المحتوى غير آمن. يذكر `onLoadIssues` كل جزء:

```tsx
import { Editor } from "@muharrir/react";

<Editor onLoadIssues={(issues) => console.table(issues)} />;
```

## المستند يفتح للقراءة فقط

كتبه إصدار أحدث من محرر، فحدّث الحزم. وإذا رفض خادم المزامنة هذا الشخص، يصبح المحرر للقراءة فقط أيضا ويخبره بذلك.

## قائمة تفتح في مكان خاطئ

إذا كان على عنصر أب `transform` أو `zoom` أو `filter` تغير حساب المواضع. يكتشف المحرر أغلبها وينقل قوائمه خارجها. إذا بقيت حالة، فأزل الخاصية من العنصر الأب أو ضع المحرر خارجه.

## اختصار لا يعمل

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
console.log(editor.diagnostics.explainKey({ key: "k", metaKey: true }));
```

يذكر كل قاعدة نظرت في المفتاح، والقاعدة التي أخذته. وهناك مفاتيح يحتفظ بها المتصفح لنفسه. راجع [لوحة المفاتيح](keyboard.md).

## لا يمكن إفلات الملفات أو لصقها

لا يوجد uploader. راجع [الوسائط والرفع والتضمين](media.md).

## مشكلة أخرى

يصف `editor.diagnostics.diagnose()` حالة المحرر. ويعيد `editor.diagnostics.exportLog()` آخر الأحداث بلا أي نص، فيمكنك إرفاقه ببلاغ عن خطأ. راجع [المراقبة](../../recipes/observability.md).
