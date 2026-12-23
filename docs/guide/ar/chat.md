# صناديق المحادثة والتعليق

لصندوق الرسائل قواعده: الإرسال بـ Enter، والرسالة التي فشلت لا تضيع، والمسودة موجودة عندما تعود. كلها مدمجة في `ChatComposer`.

<!-- demo: chat -->

## صندوق رسائل

<!-- host:
import type { ChatMessage, KeyValueStore, Uploader } from "@muharrir/core";
import type { JSONObject } from "@muharrir/core";
declare const id: string;
declare const send: (id: string, message: ChatMessage) => Promise<void>;
declare const uploader: Uploader;
declare const setTyping: (typing: boolean) => void;
declare const messages: readonly { id: string; json: JSONObject }[];
declare const rows: readonly { id: string; json: JSONObject }[];
declare const save: (id: string, json: JSONObject) => void;
declare const drafts: KeyValueStore;
-->
```tsx
import { ChatComposer } from "@muharrir/react/profiles";

export const Box = () => (
  <ChatComposer placeholder="Write a message" onSubmit={(message) => send(id, message)} />
);
```

إذا نجحت `onSubmit` فرغ الصندوق. وإذا فشلت بقي النص ويستطيع الشخص المحاولة من جديد.

في الرسالة `json` للتخزين، و`text` و`markdown` للبحث والإشعارات، و`mentions` و`attachments`، و`idempotencyKey`. يبقى هذا المفتاح كما هو إذا أرسلت نفس الرسالة مرة أخرى، فيستطيع خادمك تجاهل النسخة الثانية.

## اعرض الرسائل

لا تضع محررا لكل رسالة. استخدم `<Content>`:

```tsx
import { Content } from "@muharrir/react/ssr";

export const Messages = () => (
  <ul>
    {messages.map((message) => (
      <li key={message.id}>
        <Content preset="chat" content={message.json} />
      </li>
    ))}
  </ul>
);
```

## المسودات والملفات والحدود

```tsx
import { indexedDbKeyValue } from "@muharrir/core";
import { ChatComposer } from "@muharrir/react/profiles";

const store = indexedDbKeyValue({ name: "drafts" });

export const Box = () => (
  <ChatComposer
    draft={{ key: `conversation:${id}`, store }}
    uploader={uploader}
    limits={{ characters: 4000, attachments: 5 }}
    onTypingChange={setTyping}
    onSubmit={(message) => send(id, message)}
  />
);
```

- يحتفظ `draft` بالنص لكل محادثة، ويحذفه بعد الإرسال.
- يضيف `uploader` زرا للملفات. راجع [الوسائط والرفع والتضمين](media.md).
- تعرض `limits` عدادا وتوقف الرسالة الطويلة.
- يخبرك `onTypingChange` أن شخصا يكتب، ولا يخبرك أبدا بما يكتب.

يرسل `Enter`، ويبدأ `Shift+Enter` سطرا جديدا. وعلى شاشة اللمس يبدأ `Enter` سطرا جديدا ويرسل الزر. يغير `submitOn` ذلك. وفي القوائم والكود يحتفظ `Enter` بوظيفته، ويرسل `Mod+Enter` دائما.

## أرسل لاحقا إذا انقطع الاتصال

يحتفظ `useOutbox` بالرسائل على الجهاز ويرسلها بالترتيب عندما تعود الشبكة:

```tsx
import { indexedDbKeyValue } from "@muharrir/core";
import { browserConnectivity, ChatComposer, useOutbox } from "@muharrir/react";

const store = indexedDbKeyValue({ name: "outbox" });

export function Conversation() {
  const outbox = useOutbox({
    store,
    key: `conversation:${id}`,
    send: (message) => send(id, message),
    connectivity: browserConnectivity(window),
    multiTab: true,
  });
  return (
    <>
      {outbox.items.map((item) => (
        <p key={item.id}>{item.status}</p>
      ))}
      <ChatComposer onSubmit={outbox.enqueue} />
    </>
  );
}
```

حالة كل رسالة `queued` أو `sending` أو `failed`. الرسالة الفاشلة توقف ما بعدها حتى يبقى الترتيب صحيحا. اعرض `outbox.retry(id)` و`outbox.discard(id)`. وقد تصل الرسالة إلى خادمك مرتين بعد انهيار، بنفس `idempotencyKey`.

ارفع الملفات قبل أن تضع الرسالة في هذا الصندوق، فهو لا يحتفظ بالملفات.

## عدّل رسالة

```tsx
import { ChatComposer } from "@muharrir/react/profiles";

export const Edit = ({ message, close }: { message: { id: string; json: JSONObject }; close(): void }) => (
  <ChatComposer
    mode="edit"
    initial={message.json}
    onCancel={close}
    onSubmit={(next) => send(message.id, next)}
  />
);
```

يلغي `Esc` التعديل.

## صندوق تعليق

لحقل في نموذج، أو لتعليق فيه قوائم مهام، استخدم محررا صغيرا:

```tsx
import { CommentEditor } from "@muharrir/react/profiles";

export const Field = () => <CommentEditor placeholder="Add a note" ariaLabel="Note" />;
```

إذا كان في الصفحة كثير منها فاستخدم `LazyEditor`. يعرض النص، ويصبح محررا عندما ينقر الشخص أو يكتب:

```tsx
import { LazyEditor } from "@muharrir/react";

export const Notes = () => (
  <>
    {rows.map((row) => (
      <LazyEditor
        key={row.id}
        label={`Note ${row.id}`}
        content={row.json}
        onCommit={(json) => save(row.id, json)}
      />
    ))}
  </>
);
```

## شكل من عندك

يعطيك `useChatComposer` المحرر ودالة الإرسال والحالة بلا أي واجهة. ولصناديق الرد خارج المحادثات راجع [المسودات والمحررات المتداخلة](../../recipes/drafts-and-nested.md).
