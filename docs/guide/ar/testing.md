# اختبار الربط مع تطبيقك

تستطيع اختبار أغلب كودك بلا متصفح. في `@muharrir/testing` أدوات للكتابة وللمستندات ولفحص مخازنك.

ثبّت `@muharrir/testing` كاعتماد للتطوير، ومعها `vitest` 4 و`fast-check` 4.

## اختبر المحتوى بلا صفحة

يعمل المحرك في Node مباشرة، فاختبار مستنداتك لا يحتاج إعدادا:

```ts
import { build, createEditor } from "@muharrir/core";
import { expect, it } from "vitest";

it("adds a closing line", () => {
  const editor = createEditor({ preset: "blocks", content: build.doc(build.p(build.text("Hello"))) });
  editor.blocks.insert({ type: "paragraph", text: "Bye" }, { endOf: "doc" });
  expect(editor.getText()).toContain("Bye");
  editor.destroy();
});
```

## اكتب واضغط المفاتيح

للمفاتيح يجب أن يكون المحرر في صفحة. وتكفي jsdom:

```ts
// @vitest-environment jsdom
import { createEditor } from "@muharrir/core";
import { press, type } from "@muharrir/testing";
import { expect, it } from "vitest";

it("makes a heading", () => {
  const element = document.body.appendChild(document.createElement("div"));
  const editor = createEditor({ preset: "blocks" });
  editor.mount(element);
  type(editor, "# Title");
  press(editor, "Enter");
  expect(editor.getHTML()).toContain("<h1");
});
```

تضغط `press(editor, "k", { mod: true })` اختصارا. وتضع `caretIn(editor, "Hello")` المؤشر بعد كلمة، وتحدد `selectText` كلمة.

لا تحسب jsdom المواضع. إذا اشتكى اختبار من `getClientRects` فأضف هذا إلى ملف الإعداد:

```ts
Range.prototype.getBoundingClientRect = () => new DOMRect();
Range.prototype.getClientRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
Element.prototype.scrollIntoView = () => undefined;
```

اختبر مواضع القوائم والسحب في متصفح حقيقي.

## اختبر صفحتك في متصفح

مع Playwright ابحث عن النص بدوره (role) واكتب فيه:

<!-- host: declare const page: { goto(url: string): Promise<void>; getByRole(role: string, options: { name: string }): { click(): Promise<void> }; keyboard: { type(text: string): Promise<void>; press(key: string): Promise<void> } }; -->
```ts
await page.goto("/notes/1");
await page.getByRole("textbox", { name: "Meeting notes" }).click();
await page.keyboard.type("Hello");
await page.keyboard.press("ControlOrMeta+b");
```

الاسم يأتي من `ariaLabel`. واستخدم `ControlOrMeta` لأن الاختصارات تتبع النظام.

إذا كانت صفحتك تحفظ بعد توقف، فانتظر الطلب نفسه لا مدة ثابتة.

## بدائل لما تصله بالمحرر

لكل adapter نسخة تعيش في الذاكرة:

| لـ | استخدم | من |
| --- | --- | --- |
| التعليقات | `createMemoryCommentStore` | `@muharrir/core` |
| الإصدارات | `createMemoryVersionStore` | `@muharrir/core` |
| المستندات | `memoryDocumentStore` | `@muharrir/core` |
| المسودات والسجل وصندوق الإرسال | `memoryKeyValue` | `@muharrir/core` |
| قواعد البيانات | `memoryDatabaseAdapter` | `@muharrir/database` |
| الذكاء الاصطناعي | `scriptedProvider` | `@muharrir/ai` |

## افحص مخزنك

إذا كتبت مخزنا فشغّل عليه نفس الاختبارات التي تنجح فيها المخازن المدمجة:

<!-- host:
import type { DocumentStore } from "@muharrir/core";
declare const myDocumentStore: () => DocumentStore;
-->
```ts
import { documentStoreContract } from "@muharrir/testing";

documentStoreContract("my store", () => myDocumentStore());
```

تفحص الحفظ والتعارض وما يحدث عندما يصل نفس الحفظ مرتين. وتفعل `keyValueStoreContract` و`nestedStoreContract` نفس الشيء للأنواع الأخرى.

## مستندات للاختبار

```ts
import { generateDoc, HOSTILE_DOCS } from "@muharrir/testing";

const long = generateDoc({ blocks: 2_000, mix: "rich", seed: 1 });
console.log(long, HOSTILE_DOCS.length);
```

تصنع `generateDoc` نفس المستند لنفس الـ seed. وفي `HOSTILE_DOCS` مستندات تالفة وغير آمنة. مررها على كود الاستيراد والحفظ عندك. وتصنع `arbitraryDoc` مستندات عشوائية لـ fast-check.
