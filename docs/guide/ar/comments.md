# التعليقات

يحدد الناس نصا ويبدؤون سلسلة تعليقات ويرد بعضهم على بعض. لا يحتفظ المستند إلا بعلامة فيها معرّف السلسلة، ونص التعليقات في مخزن عندك.

<!-- demo: comments -->

## أضف التعليقات

```tsx
import { createMemoryCommentStore } from "@muharrir/core";
import { CommentsPanel, Editor } from "@muharrir/react";

const me = { id: "ada", name: "Ada" };
const comments = createMemoryCommentStore({ user: me });

export const Page = () => (
  <Editor preset="blocks" user={me} comments={comments}>
    <CommentsPanel users={(id) => (id === me.id ? me : undefined)} />
  </Editor>
);
```

حدد نصا واضغط `Mod+Alt+M`، أو استخدم الزر في شريط الأدوات. المخزن المؤقت في الذاكرة للتجربة، ويفرغ بعد إعادة التحميل.

تحول `users` معرّف الكاتب إلى اسم وصورة. وبدونها تعرض اللوحة المعرّف.

في اللوحة ثلاث قوائم: السلاسل المفتوحة، والمحلولة، والتي حذف نصها. حذف النص لا يحذف النقاش.

## مخزن من عندك

يحتفظ المخزن بالسلاسل ويخبر المحرر عندما تتغير:

<!-- host:
import type { Comment } from "@muharrir/core";
import type { Thread } from "@muharrir/core";
declare const http: { post<T>(path: string, body?: unknown): Promise<T>; patch<T>(path: string, body?: unknown): Promise<T>; del(path: string): Promise<void> };
declare const onThreads: (docId: string, listener: (threads: readonly Thread[]) => void) => void;
declare const role: "reader" | "writer";
-->
```ts
import { type CommentStore, createStore, type Thread } from "@muharrir/core";

export function commentsOf(docId: string): CommentStore {
  const threads = createStore<readonly Thread[]>([]);
  const path = `/api/docs/${docId}/threads`;
  onThreads(docId, (next) => threads.set(next));
  return {
    threads,
    create: (input) => http.post<Thread>(path, input),
    reply: (threadId, body) => http.post<Comment>(`${path}/${threadId}`, { body }),
    edit: (threadId, id, body) => http.patch(`${path}/${threadId}/${id}`, { body }),
    delete: (threadId, id) => http.del(id ? `${path}/${threadId}/${id}` : `${path}/${threadId}`),
    resolve: (threadId, resolved) => http.patch(`${path}/${threadId}`, { resolved }),
    can: (action) => role === "writer" || action === "create" || action === "reply",
  };
}
```

تمثل `onThreads` ما يستخدمه خادمك لإرسال التغييرات: socket أو استعلام حي أو مؤقت.

- استدع `threads.set` بقائمة جديدة بعد كل تغيير، وبعد تغييراتك أنت أيضا.
- تضاف العلامة بعد أن تنتهي `create`. وإذا فشلت فلا يبقى شيء في النص.
- نص التعليق مستند صغير. اعرضه بـ `<Content preset="comment">`.
- تخفي `can` الأزرار. وعلى خادمك أن يفحص نفس الصلاحيات من جديد.

## تعليق بلا تعديل

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" mode="commentOnly" />;
```

يستطيع الناس القراءة والتحديد والتعليق، ولا يستطيعون تغيير النص. علامة السلسلة الجديدة تغيير في المستند أيضا، فيجب أن يقبل خادمك هذا التغيير ممن يحق له التعليق فقط، ولا يقبل منه غيره.

## من الكود

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
editor.on("commentClick", (event) => console.log(event));
console.log(editor.comments.orphans());
```

يستطيع `editor.comments` أيضا إنشاء سلسلة على التحديد، ومعرفة مكان السلسلة، وإزالة علامتها.

## النسخ والتصدير

لا تنتقل السلاسل مع النص المنسوخ، ولا تظهر علاماتها في الملفات المصدرة. وإضافة تعليق أو حله ليس جزءا من التراجع.
