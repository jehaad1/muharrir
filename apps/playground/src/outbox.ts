import {
  type ChatMessage,
  createOutbox,
  indexedDbKeyValue,
  type JSONObject,
  webOutboxCoordinator,
} from "@muharrir/core";

/**
 * Two-tab outbox demo for the e2e (`docs/internals/edge-cases.md` EC-CHT-21): the "host" is `localStorage["sent"]` (shared by the tabs), so a
 * test can count deliveries. `?offline` keeps `send` rejecting until `window.__tab.allow()` is called.
 */
const params = new URLSearchParams(location.search);
let allowed = !params.has("offline");
const coordinator = webOutboxCoordinator("demo");
const outbox = createOutbox({
  store: indexedDbKeyValue({ name: "muharrir-outbox-demo" }),
  key: "demo",
  baseDelayMs: 50,
  maxDelayMs: 100,
  ...(coordinator ? { coordinator } : {}),
  send: async (m) => {
    if (!allowed) throw new Error("offline");
    const sent = JSON.parse(localStorage.getItem("sent") ?? "[]") as string[];
    localStorage.setItem("sent", JSON.stringify([...sent, m.idempotencyKey]));
  },
});

const list = document.getElementById("queue");
const render = (): void => {
  if (!list) return;
  list.replaceChildren(
    ...outbox.items.getSnapshot().map((item) => {
      const li = document.createElement("li");
      li.dataset["id"] = item.id;
      li.textContent = `${item.id} (${item.status})`;
      return li;
    }),
  );
};
outbox.items.subscribe(render);
render();

const message = (text: string): ChatMessage => ({
  json: { type: "doc", content: [{ type: "paragraph" }] } as JSONObject,
  markdown: text,
  text,
  attachments: [],
  mentions: [],
  idempotencyKey: text,
});

declare global {
  interface Window {
    __tab?: {
      enqueue(text: string): Promise<void>;
      allow(): Promise<void>;
      ids(): string[];
    };
  }
}
window.__tab = {
  enqueue: (text) => outbox.enqueue(message(text)),
  allow: () => {
    allowed = true;
    return outbox.flush();
  },
  ids: () => outbox.items.getSnapshot().map((i) => i.id),
};
