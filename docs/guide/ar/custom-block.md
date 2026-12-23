# كتلة من صنعك

أضف كتلة غير موجودة، مثل بطاقة وصفة أو منتج. هناك طريقتان: إطار بداخله محرر، أو كتلة تعرّفها كاملة.

<!-- demo: custom-block -->

## كتلة بداخلها محرر

تحتاج استدعاء واحدا. يكتب الناس داخل الكتلة كما يكتبون في أي محرر:

```tsx
import { build, defineNestedEditorBlock } from "@muharrir/core";
import { Editor, type EditorUI } from "@muharrir/react";

const recipeCard = defineNestedEditorBlock({
  id: "recipeCard",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
  label: "Recipe",
});

const ui: EditorUI = {
  slash: {
    add: [
      {
        id: "recipeCard",
        feature: "recipeCard",
        title: "Recipe",
        run: (editor) => editor.commands.insertBlock("recipeCard", { doc: build.doc(build.p()) }),
      },
    ],
  },
};

export const Page = () => <Editor preset="blocks" extend={[recipeCard]} ui={ui} />;
```

يحفظ `storage: { kind: "attr" }` المستند الداخلي داخل الكتلة. أما `{ kind: "reference" }` فيحفظ معرّفا فقط، ويبقى المستند في مخزن عندك، فتستطيع صفحتان عرض نفس المستند. راجع [المسودات والمحررات المتداخلة](../../recipes/drafts-and-nested.md).

مرر إلى `extend` قائمة لا تتغير بين مرة وأخرى من الرسم.

## كتلة تعرّفها كاملة

بني محرر على TipTap، فالكتلة عنصر TipTap داخل ميزة. ثبّت `@tiptap/core` بنفس الإصدار الذي تستخدمه `@muharrir/core`.

```ts
import { defineFeature } from "@muharrir/core";
import { mergeAttributes, Node } from "@tiptap/core";

export const product = defineFeature({
  id: "product",
  group: "structure",
  nodes: ["product"],
  blockAttrs: { types: ["product"], keys: ["id"] },
  sanitize: {
    nodes: { product: (attrs) => ({ ...attrs, name: String(attrs["name"] ?? "").slice(0, 200) }) },
  },
  extensions: () => [
    Node.create({
      name: "product",
      group: "block",
      atom: true,
      addAttributes: () => ({
        name: {
          default: "",
          parseHTML: (element) => element.getAttribute("data-name") ?? "",
          renderHTML: (attrs) => ({ "data-name": attrs["name"] }),
        },
      }),
      parseHTML: () => [{ tag: "div[data-product]" }],
      renderHTML: ({ node, HTMLAttributes }) => [
        "div",
        mergeAttributes(HTMLAttributes, { "data-product": "" }),
        String(node.attrs["name"]),
      ],
      renderMarkdown: (node) => `**${String(node.attrs?.["name"] ?? "")}**`,
    }),
  ],
});
```

وظيفة كل جزء:

- يعطي `blockAttrs` الكتلة معرّفا ثابتا، فيستطيع الكود والتعليقات والروابط الإشارة إليها.
- ينظف `sanitize` خصائص كل مستند يفتح أو يلصق. لا تثق بها بدونه.
- يستخدم `parseHTML` و`renderHTML` للشاشة وللنسخ واللصق وللتصدير.
- يحدد `renderMarkdown` ما يظهر في Markdown. وبدونه لا يكتب إلا النص الذي داخل الكتلة، ويذكرها التقرير ضمن ما ضاع. وهذه الكتلة تحفظ اسمها في خاصية، فلن يكتب منها شيء.

استخدمها مثل الأولى عبر `extend={[product]}`، وأدرجها بـ `editor.commands.insertBlock("product", { name: "Lamp" })`. ونسّقها بـ CSS من عندك على `[data-product]`.

## في كل مكان يصل إليه المستند

المستند الذي فيه كتلتك يحتاج الميزة أينما فتح: في المحرر وفي `<Content>` وعلى خادمك:

<!-- host:
import type { AnyFeature } from "@muharrir/core";
declare const product: AnyFeature;
-->
```ts
import { createContentEngine } from "@muharrir/core";

export const engine = createContentEngine({ preset: "blocks", extend: [product] });
```

المحرر الذي لا يملك الميزة يزيل الكتلة عند فتح المستند، ويذكر ذلك في `onLoadIssues`.

## ميزة بخيارات ومفاتيح

تقبل `defineFeature` أيضا `options` و`requires`، و`messages` للنصوص المترجمة، و`agent` وهو وصف للذكاء الاصطناعي. وتوقف ميزتك مثل غيرها بـ `features={{ product: false }}`.

لإضافة اختصار راجع [لوحة المفاتيح](keyboard.md).
