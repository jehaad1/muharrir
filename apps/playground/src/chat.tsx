import "@muharrir/styles/muharrir.css";
import type { ChatMessage, JSONObject, Transport, Uploader } from "@muharrir/core";
import { memoryKeyValue } from "@muharrir/core";
import { ChatComposer, Content } from "@muharrir/react";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page, Readout } from "./page.tsx";

/**
 * Chat fixture: static `<Content>` messages (no editor per message) above one composer.
 * `?fail=1` makes the first send fail, `?locale=ar` renders Arabic/RTL, `?theme=dark`, `?mod` forces ⌘/Ctrl+Enter.
 */
const params = new URLSearchParams(location.search);
const locale = params.get("locale") ?? "en";
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";

const uploader: Uploader = {
  sign: async (meta) => ({
    url: `https://upload.example/${meta.key}`,
    publicUrl: `https://cdn.example/${meta.key}`,
  }),
};
const transport: Transport = async () => {
  await new Promise((r) => setTimeout(r, 150));
  return { status: 200 };
};

interface Sent {
  readonly key: string;
  readonly json: JSONObject;
  readonly files: number;
}

function App(): React.JSX.Element {
  const [messages, setMessages] = useState<readonly Sent[]>([]);
  const [calls, setCalls] = useState(0);
  const [typing, setTyping] = useState<readonly boolean[]>([]);
  const drafts = useMemo(() => memoryKeyValue(), []);
  const failFirst = params.get("fail") !== null;
  return (
    <Page
      title={locale === "ar" ? "محادثة" : "Conversation"}
      dir={locale === "ar" ? "rtl" : "ltr"}
      theme={theme}
      fill
    >
      <ul className="pg-list pg-messages" aria-label="Messages">
        {messages.map((m) => (
          <li key={m.key} data-testid="message">
            <Content content={m.json} />
            {m.files > 0 ? <small>{m.files} attachment(s)</small> : null}
          </li>
        ))}
      </ul>
      <ChatComposer
        locale={locale}
        theme={theme}
        autoFocus
        uploader={uploader}
        transport={transport}
        draft={{ key: "conversation-1", store: drafts, debounceMs: 100 }}
        limits={{ characters: 60, attachments: 3 }}
        onTypingChange={(t) => setTyping((x) => [...x, t])}
        {...(params.get("mod") !== null ? { submitOn: "mod-enter" as const } : {})}
        onSubmit={async (m: ChatMessage) => {
          setCalls((c) => c + 1);
          await new Promise((r) => setTimeout(r, 50));
          if (failFirst && calls === 0) throw new Error("Network unreachable");
          setMessages((x) => [
            ...x,
            { key: m.idempotencyKey, json: m.json, files: m.attachments.length },
          ]);
        }}
      />
      <p className="pg-readouts">
        <Readout label={locale === "ar" ? "مرات الإرسال" : "Send calls"}>{calls}</Readout>
        <Readout label={locale === "ar" ? "أحداث الكتابة" : "Typing events"}>
          {typing.map(String).join(",")}
        </Readout>
      </p>
    </Page>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
