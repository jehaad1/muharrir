import type { JSONObject } from "@muharrir/core";
import { ChatComposer, Content } from "@muharrir/react";
import { useState } from "react";
import { type DemoProps, doc, p } from "./_content.ts";

export default function Chat({ lang, theme }: DemoProps) {
  const ar = lang === "ar";
  const [messages, setMessages] = useState<readonly { id: string; json: JSONObject }[]>([
    { id: "first", json: doc(p(ar ? "وصلت المسودة؟" : "Did the draft arrive?")) },
  ]);
  return (
    <div className="demo-chat">
      <ul>
        {messages.map((m) => (
          <li key={m.id} data-own={m.id !== "first" || undefined}>
            <Content content={m.json} />
          </li>
        ))}
      </ul>
      <ChatComposer
        locale={lang}
        theme={theme}
        placeholder={ar ? "اكتب رسالة" : "Write a message"}
        onSubmit={async (m) => {
          setMessages((all) => [...all, { id: m.idempotencyKey, json: m.json }]);
        }}
      />
    </div>
  );
}
