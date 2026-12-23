# الذكاء الاصطناعي والوكلاء

يستطيع المساعد إعادة صياغة التحديد، وكتابة مسودة، واقتراح الكلمات التالية. ويستطيع الوكيل (agent) تعديل المستند بعمليات مفحوصة. أنت تختار النموذج، ويبقى المفتاح على خادمك.

<!-- demo: ai -->

## أضف المساعد

<!-- host:
import type { JSONObject, MuharrirEditor } from "@muharrir/core";
import type { AIProvider } from "@muharrir/ai";
declare const editor: MuharrirEditor;
declare const doc: JSONObject;
declare const provider: AIProvider;
declare const getToken: () => Promise<string>;
declare const findPages: (query: string) => Promise<string[]>;
declare const currentUser: (req: Request) => Promise<{ id: string } | null>;
-->
```tsx
import { AIAssistant, AIToolbarButton, openRouter } from "@muharrir/ai";
import { Editor } from "@muharrir/react";

const provider = openRouter({
  endpoint: "/api/ai",
  getAuthToken: getToken,
  models: { default: "<model>" },
});

export const Page = () => (
  <Editor preset="blocks">
    <AIAssistant provider={provider}>
      <AIToolbarButton />
    </AIAssistant>
  </Editor>
);
```

قيمة `endpoint` مسار على خادمك. لا يرى المتصفح المفتاح أبدا.

- يفتح `Mod+J` القائمة: إعادة صياغة واختصار وترجمة ومتابعة وغيرها.
- يفتح `Mod+Shift+J` الوكيل.
- يظهر اقتراح بلون رمادي بعد توقف قصير، ويقبله `Tab`. ويوقف `ghost={false}` ذلك.

يرى الناس كل تغيير قبل أن يثبت، وتراجع واحد يلغي تشغيلا كاملا.

## المسار على خادمك

```ts
import { createAiProxy } from "@muharrir/ai/server";

export const POST = createAiProxy({
  apiKey: () => process.env["OPENROUTER_API_KEY"],
  authenticate: async (req) => {
    const user = await currentUser(req);
    return user ? { userId: user.id } : null;
  },
  allowedModels: ["<model>"],
  rateLimit: { limit: 30, windowMs: 60_000 },
});
```

يأخذ `Request` ويعيد `Response`، فيعمل في Next.js وCloudflare Workers وNode. ولا يمرر إلا الحقول التي يعرفها. يحسب الحد الأقصى للطلبات في الذاكرة، فإذا كانت عندك عدة خوادم فأضف حدا مشتركا من عندك. وفي [وسيط OpenRouter](../../recipes/openrouter-proxy.md) المزيد.

هذا الوسيط ومعه الـ provider مختبران على نسخة محلية من البروتوكول، لا على الخدمة الحقيقية.

## خدمة أخرى

الـ provider واجهة واحدة اسمها `AIProvider`. اكتب واحدة منها لتستخدم خدمة أخرى. أما `scriptedProvider` فيجيب من قائمة ولا يحتاج شبكة، ويناسب العروض والاختبارات:

```ts
import { scriptedProvider } from "@muharrir/ai";

export const demo = scriptedProvider([{ text: "A shorter sentence." }]);
```

## أعط الوكيل أداة

```tsx
import { AIAssistant, defineAgentTool } from "@muharrir/ai";

const search = defineAgentTool({
  name: "search_pages",
  label: "Searching your pages",
  description: "Find pages by their title.",
  inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  run: async (args) => {
    const { query } = args as { query: string };
    return { ok: true, pages: await findPages(query) };
  },
});

export const Assistant = () => <AIAssistant provider={provider} agent={{ tools: [search] }} />;
```

تنتظر تغييرات المستند موافقة الشخص. ويطبقها `agent={{ autoApply: true }}` فورا.

## دع وكيلك يعدّل

يرسل الوكيل عمليات. تفحص أولا، ثم تطبق كلها أو لا يطبق منها شيء:

```ts
const report = editor.agent.applyOperations([
  { op: "replace_text", find: "teh", replace: "the" },
  { op: "insert_blocks", position: { endOf: "doc" }, markdown: "## Next steps" },
]);
if (!report.committed) console.log(report.errors);
```

يذكر `editor.agent.manifest()` ما يدعمه هذا المحرر. ويعطي `editor.agent.prompt()` نفس الشيء كنص للنموذج. وفي `editor.agent.operationSchemas()` صيغة JSON Schema لكل عملية.

وعلى الخادم يعمل نفس الشيء بلا محرر:

```ts
import { applyOperations } from "@muharrir/core";

const { json, report } = applyOperations(doc, [{ op: "replace_text", find: "teh", replace: "the" }]);
```

## حافظ على الأمان

تعامل مع نص المستند كبيانات. قد يحمل تعليمات كتبها شخص آخر. يعلّم المساعد النص للنموذج على أنه بيانات، وهذا يقلل الخطر ولا يزيله. افحص الصلاحيات داخل كل أداة.

لتخفي البيانات الشخصية قبل أن تخرج من المحرر، أو لتوقف الذكاء الاصطناعي عن بعض الناس، استخدم الخيار `policy`. راجع [سياسات المؤسسات](../../recipes/enterprise-policy.md).
