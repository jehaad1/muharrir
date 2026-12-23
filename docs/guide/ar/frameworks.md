# Next.js وVite وغيرهما

المحرر مكوّن يعمل في المتصفح ومعه ملف أنماط واحد. هذه الصفحة تبين مكان كل منهما في البيئات الشائعة.

## Next.js مع App Router

استورد ملف الأنماط في الـ layout الرئيسي:

```tsx
// app/layout.tsx
import "@muharrir/styles/muharrir.css";
import type { ReactNode } from "react";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

ضع المحرر في ملف يبدأ بـ `"use client"`. وتبقى الصفحة حوله مكوّن خادم:

```tsx
// app/note-editor.tsx
"use client";
import { Editor } from "@muharrir/react";

export const NoteEditor = () => <Editor preset="blocks" />;
```

يرسل الخادم المستند كـ HTML مقروء، ثم يحل المحرر مكانه بعد تحميل الصفحة. التفاصيل في [العرض من الخادم](ssr.md).

## Next.js مع Pages Router

استورد ملف الأنماط في `pages/_app.tsx`، ثم استخدم المحرر في أي صفحة. لا تحتاج `"use client"`:

```tsx
// pages/index.tsx
import { Editor } from "@muharrir/react";

export default function Home() {
  return <Editor preset="blocks" />;
}
```

## Vite

```tsx
// src/main.tsx
import "@muharrir/styles/muharrir.css";
import { Editor } from "@muharrir/react";
import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (root) createRoot(root).render(<Editor preset="blocks" />);
```

لا تضف شيئا إلى `vite.config.ts`.

## Tailwind

مع Tailwind 4 اكتب ترتيب الطبقات قبل أوامر الاستيراد، حتى تغلب أصنافك أنماط المحرر:

```css
@layer theme, base, muharrir, components, utilities;
@import "tailwindcss";
@import "@muharrir/styles/muharrir.css";
```

مع Tailwind 3، أو أي reset خارج الطبقات، استورد `@muharrir/styles/muharrir.flat.css` بعد الـ reset بدلا من ذلك. السبب مشروح في [التعايش مع أنماط الصفحة](../../recipes/host-css.md).

## Expo

يعمل المحرر داخل DOM component. صفحة [Expo](../../recipes/expo.md) فيها الإعداد كاملا. هذا الدعم تجريبي ولم يشغّل على أجهزة حقيقية.

## بلا React

تعمل `@muharrir/core` في المتصفح وفي Node وفي الـ workers. لا تحتاج React، ولا تحتاج DOM قبل أن تضع المحرر في الصفحة:

```ts
import { createEditor } from "@muharrir/core";

const element = document.getElementById("editor");
const editor = createEditor({ preset: "blocks" });
if (element) editor.mount(element);
```

تحصل على المحرك بلا قوائم ولا أشرطة أدوات، لأنها مكوّنات React. استدع `editor.destroy()` عندما تنتهي.

## سياسة أمان محتوى صارمة

لا يستخدم المحرر `eval` ولا سكربتات داخل الصفحة. الجداول تحتاج أنماطا داخل العناصر لعرض أعمدتها. راجع [CSP صارمة](../../recipes/csp.md).
