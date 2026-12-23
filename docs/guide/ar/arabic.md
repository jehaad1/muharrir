# العربية والكتابة من اليمين

العربية مدمجة في المحرر: القوائم، واتجاه كل كتلة، والأرقام، والبحث. وتختلط العربية والإنجليزية في مستند واحد بلا مشكلة.

<!-- demo: arabic -->

## اللغة والاتجاه

```tsx
import { Editor } from "@muharrir/react";

<Editor locale="ar" />;
```

تحدد `locale` لغة القوائم واتجاه الإطار. الإنجليزية والعربية مدمجتان.

تعرف كل كتلة اتجاهها من نصها. ويستطيع الناس تحديد اتجاه الكتلة من قائمتها. لتفرض اتجاها واحدا على كل الكتل مرر `dir="rtl"` أو `dir="ltr"`.

المحررات الصغيرة في `@muharrir/react/profiles` تعرف الإنجليزية فقط لتبقى صغيرة. أعطها اللغة:

```tsx
import { LOCALES } from "@muharrir/core";
import { MiniEditor } from "@muharrir/react/profiles";

<MiniEditor locale={LOCALES.ar} />;
```

## الأرقام

ترقيم القوائم 1 و2 و3. إذا أردت ١ و٢ و٣ فمرر `numerals="arab"`. النص المخزن لا يتغير.

```tsx
import { Editor } from "@muharrir/react";

<Editor locale="ar" numerals="arab" />;
```

## الخطوط

يستخدم المحرر خطوط النظام. اكتب خطا عربيا تحبه بعد الخط اللاتيني، ويختار المتصفح لكل حرف ما يناسبه:

```css
.muharrir-root {
  --muharrir-font-sans: "Inter", "IBM Plex Sans Arabic", system-ui, sans-serif;
}
```

## البحث

يتجاهل البحث التشكيل ويجمع صور الحرف الواحد: البحث عن `محمد` يجد `مُحَمَّد`. والقوائم مثله. راجع [البحث](search.md).

## الصفحات المنشورة

يحتفظ `<Content>` باتجاه كل كتلة. ضع `lang` أيضا حتى تعرف المتصفحات وقارئات الشاشة اللغة:

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const doc: JSONObject;
-->
```tsx
import { Content } from "@muharrir/react/ssr";

export const Published = () => <Content content={doc} lang="ar" dir="rtl" />;
```

## لغة أخرى أو كلمات من عندك

اللغة كائن من الرسائل. ابدأ من الإنجليزية وترجم:

```ts
import { LOCALES } from "@muharrir/core";

const german = {
  ...LOCALES.en,
  locale: "de",
  messages: { ...LOCALES.en.messages, "slash.empty": "Nichts gefunden" },
};
```

مررها هكذا: `locale={german}`. وبنفس الطريقة تغير كلمات قليلة من لغة مدمجة. والمفتاح غير الموجود خطأ في الأنواع.

## ما الذي فحص

التخطيط مفحوص في الاتجاهين بالصور والاختبارات. أما كلمات الواجهة العربية فلم يراجعها محرر لغوي عربي بعد.
