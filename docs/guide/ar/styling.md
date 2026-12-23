# التنسيق

شكل المحرر يأتي من متغيرات CSS. غيّر بعضها ويتبعها المحرر كله، في الوضع الفاتح والداكن.

<!-- demo: styling -->

## الألوان والخط والزوايا

ضع المتغيرات على `.muharrir-root`، أو على محرر واحد عبر `className` أو `style`:

```css
.muharrir-root {
  --muharrir-accent: #2c6e63;
  --muharrir-font-sans: "Inter", system-ui, sans-serif;
  --muharrir-radius-md: 6px;
  --muharrir-content-width: 720px;
}
```

تجد كل متغير وقيمته الافتراضية في [كل متغيرات التنسيق](../../generated/reference/tokens.md). تباين الألوان المدمجة مفحوص. افحص تباين ألوانك.

## الفاتح والداكن

```tsx
import { Editor } from "@muharrir/react";

<Editor theme="system" />;
```

قيمة `theme` هي `light` أو `dark` أو `system`. وبدونها يتبع المحرر إعداد النظام.

اللون الذي تضعه يسري على الاثنين. لتعطي الوضع الداكن قيمته الخاصة، اكتبها مرتين، مرة لكل طريق يوصل إليه:

```css
.muharrir-root[data-muharrir-theme="dark"] {
  --muharrir-accent: #7ad1b4;
}
@media (prefers-color-scheme: dark) {
  .muharrir-root:not([data-muharrir-theme="light"]) {
    --muharrir-accent: #7ad1b4;
  }
}
```

## الحجم والعرض والإطار

```tsx
import { Editor } from "@muharrir/react";

<Editor width="wide" frame="none" />;
```

- قيمة `width` هي `narrow` أو `default` أو `wide` أو `full`. وهي تحد طول السطر لا المحرر.
- يزيل `frame="none"` الحد الخارجي، لمحرر هو جزء من صفحتك.
- تحدد `--muharrir-control-sm` و`-md` و`-lg` ارتفاع عناصر التحكم. وعلى شاشة اللمس يرفعها المحرر إلى 44 بكسل على الأقل.

## أسماء الأصناف وTailwind

كل جزء يقبل أصنافك:

```tsx
import { Editor } from "@muharrir/react";

<Editor classNames={{ content: "max-w-3xl", toolbar: "border-0" }} />;
```

الأجزاء هي `root` و`editor` و`toolbar` و`content` و`statusBar` و`bubble` و`slash` و`blockMenu` و`handle` و`mobileToolbar`.

الأنماط داخل طبقة CSS اسمها `muharrir`، فتغلبها أصنافك بلا `!important`. وبعض ملفات الـ reset تلغي شكل القوائم والعناوين. راجع [التعايش مع أنماط الصفحة](../../recipes/host-css.md).

## الخطوط

اعرض خطك الخاص في قائمة الخطوط. يحمله المحرر ويعرض الخط البديل حتى يصل:

```tsx
import { Editor } from "@muharrir/react";

const fonts = {
  brand: { label: "Brand", name: "Brand Sans", src: ["/fonts/brand.woff2"], fallback: "Georgia, serif" },
};

export const Page = () => (
  <Editor
    preset="document"
    fonts={fonts}
    features={{ fontFamily: { families: ["sans", "serif", "mono", "brand"] } }}
  />
);
```

## اعزل أنماط الصفحة

إذا كانت أنماط الصفحة تفسد المحرر ولا تستطيع تغييرها، فضعه داخل shadow root:

```tsx
import css from "@muharrir/styles/muharrir.css?inline";
import { Editor } from "@muharrir/react";

<Editor shadow={{ styles: [css] }} />;
```

الإضافة `?inline` طريقة Vite للحصول على ملف الأنماط كنص. ولأدوات البناء الأخرى طرقها.

## غيّر الأجزاء نفسها

لإضافة أزرار أو نقل قوائم أو استبدال جزء كامل، راجع [شريط الأدوات والقوائم](toolbar.md).
