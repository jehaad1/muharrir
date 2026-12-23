# الأمان

ينظف المحرر ما يفتحه وما يلصقه الناس. لكنه يعمل في المتصفح، ويستطيع أي شخص إرسال طلب إلى خادمك بدونه. هذه الصفحة تذكر ما يجب أن يفحصه الخادم.

## افحص كل مستند تحفظه

مرره على محرك المحتوى، وخزّن النتيجة لا الطلب:

<!-- host:
declare const currentUser: (req: Request) => Promise<{ id: string } | null>;
declare const mayEdit: (userId: string, docId: string) => Promise<boolean>;
declare const store: (docId: string, json: object) => Promise<void>;
-->
```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks", limits: { maxJsonBytes: 2_000_000 } });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser(req);
  if (!user || !(await mayEdit(user.id, id))) return new Response("Forbidden", { status: 403 });
  try {
    const { json, status } = engine.load(await req.text());
    if (status === "newer" || status === "failed") return new Response("Update first", { status: 409 });
    await store(id, json);
    return new Response(null, { status: 204 });
  } catch {
    return new Response("Not a valid document", { status: 400 });
  }
}
```

يبقي المحرك العناصر والتنسيقات والخصائص التي يعرفها فقط، ويزيل عناوين السكربتات من الروابط والصور. استخدم نفس الإعداد والمزايا التي في المحرر، وإلا سقطت أجزاء من المستند.

تكون `status` بقيمة `newer` إذا كتب المستند إصدار أحدث من محرر. ارفضه، لأن الخادم الأقدم لا يستطيع تخزينه بلا فقد للأجزاء الجديدة.

## الأوضاع ليست صلاحيات

الوضع `mode="readOnly"` والكتل المقفلة و`commentOnly` ترشد الشخص أمام الشاشة، ولا توقف طلبا. وكذلك `can()` في مخازن التعليقات وقواعد البيانات: تخفي الأزرار فقط. افحص صلاحية الشخص في كل مسار.

## العرض

يفحص `<Content>` و`engine.toHTML` المستند قبل صنع HTML. لا يخرج منهما عنوان يشغل سكربتا، والكتلة المجهولة لا يبقى منها إلا نصها. ومع ذلك افتح المستند بـ `engine.load` أولا، فهي تحدّث المستند القديم أيضا وتخبرك بما كان فيه من خطأ.

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
export const render = (stored: string) => engine.toHTML(engine.load(stored).json);
```

إذا غيرت هذا الـ HTML بعد ذلك، أو ضممته إلى نص من مكان آخر، فتنظيفه عليك.

لا تخزّن HTML من المتصفح وتعرضه للآخرين. خزّن الـ JSON واصنع الـ HTML على الخادم.

## الرفع

- وقّع طلبا واحدا لملف واحد ولمدة قصيرة. مفاتيح التخزين لا تصل إلى المتصفح أبدا.
- افحص الحجم والنوع مرة أخرى عند التوقيع. فحص المتصفح يساعد الناس ولا يحميك.
- ضع الملفات في مسار يخص صاحبها، واعرضها من نطاق غير نطاق تطبيقك.

في [الرفع إلى R2](../../recipes/uploads-r2.md) مسار كامل.

## الإشارات المرجعية والصفحات التي يقرؤها خادمك

الإشارة المرجعية (bookmark) تجعل خادمك يفتح عنوانا كتبه شخص. افحصه أولا:

```ts
import { isPublicFetchUrl } from "@muharrir/core";

isPublicFetchUrl("http://169.254.169.254/"); // false
isPublicFetchUrl("https://example.com/post"); // true
```

هذا يفحص العنوان نفسه فقط. قد يقود اسم عام إلى جهاز داخلي، فافحص العنوان مرة أخرى بعد استعلام DNS وبعد كل تحويل.

## الذكاء الاصطناعي

يبقى مفتاح النموذج على خادمك خلف مسار منك. تفحص `createAiProxy` من `@muharrir/ai/server` الشخص والنموذج وعدد الطلبات. راجع [الذكاء الاصطناعي والوكلاء](ai.md).

تعامل مع نص المستند كبيانات. قد يحمل تعليمات كتبها شخص آخر. أعط الوكيل الأدوات التي يحتاجها فقط، وافحص الصلاحيات داخل كل أداة.

## التحرير المشترك

الخادم هو من يقرر من يقرأ المستند ومن يكتب فيه، لكل اتصال. من يحق له القراءة فقط يجب ألا يستطيع إرسال تغييرات. وفحص المستند النهائي عند تخزينه عادة جيدة هنا أيضا.

## قواعد الشركة

يستطيع الخيار `policy` أن يمنع النسخ أو التصدير أو الرفع أو الذكاء الاصطناعي، وأن يخفي البيانات الشخصية عند التصدير، وأن يسجل كل إجراء. هو عون للملتزمين. راجع [سياسات المؤسسات](../../recipes/enterprise-policy.md).

## المزيد

- [CSP صارمة](../../recipes/csp.md)
- [الوسائط والرفع والتضمين](media.md)

لم تراجع أي جهة خارجية أمان محرر حتى الآن.
