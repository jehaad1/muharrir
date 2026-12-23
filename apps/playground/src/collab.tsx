import "@muharrir/styles/muharrir.css";
import { type PresenceRecord, type PresenceTransport, transportPresence } from "@muharrir/collab";
import {
  build,
  type CommentStore,
  createContentEngine,
  createMemoryAuthority,
  createMemoryCommentStore,
  type OtSync,
  openOtSync,
  type PresenceAdapter,
} from "@muharrir/core";
import { CommentsPanel, Editor } from "@muharrir/react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

const engine = createContentEngine({ preset: "blocks" });
const SEED = engine.load(
  build.doc(
    build.h(1, build.text("Two people, one document")),
    build.p(
      build.text(
        "Type in either editor: the other follows. Select text and press Ctrl+Alt+M to comment.",
      ),
    ),
    build.p(build.text("مرحباً، يعمل هذا أيضاً بالعربية.")),
  ),
).json;

/** The "server": one authoritative step log, one comment store, one presence channel shared by both clients. */
const authority = createMemoryAuthority(engine.compiled.schema, SEED);
const comments: Record<string, CommentStore> = {};
const records = new Map<string, PresenceRecord>();
const watchers = new Set<(r: readonly PresenceRecord[]) => void>();
const presenceTransport: PresenceTransport = {
  publish(record) {
    records.set(record.userId, record);
    for (const w of watchers) w([...records.values()]);
  },
  watch(cb) {
    watchers.add(cb);
    cb([...records.values()]);
    return () => watchers.delete(cb);
  },
  leave(id) {
    records.delete(id);
    for (const w of watchers) w([...records.values()]);
  },
};
// One shared thread list: both users see the same threads, each acts as themselves.
const shared = createMemoryCommentStore({ user: { id: "ada", name: "Ada" } });
const storeFor = (id: string): CommentStore => {
  comments[id] ??= { ...shared, can: () => true };
  return comments[id] as CommentStore;
};

const USERS = [
  { id: "ada", name: "Ada" },
  { id: "bob", name: "Bob" },
] as const;

function Client({
  user,
  offline,
}: {
  user: (typeof USERS)[number];
  offline: boolean;
}): React.JSX.Element | null {
  const net = useRef({ offline });
  net.current.offline = offline;
  const [sync, setSync] = useState<OtSync | null>(null);
  const [presence, setPresence] = useState<PresenceAdapter | null>(null);
  useEffect(() => {
    let alive = true;
    const gate = {
      ...authority,
      submit: (...a: Parameters<typeof authority.submit>) =>
        net.current.offline ? Promise.reject(new Error("offline")) : authority.submit(...a),
      pull: (...a: Parameters<typeof authority.pull>) =>
        net.current.offline ? Promise.reject(new Error("offline")) : authority.pull(...a),
    };
    void openOtSync({
      transport: gate,
      clientId: `${user.id}-${Math.random().toString(36).slice(2, 6)}`,
      user,
      retryMs: { min: 200, max: 1000 },
    }).then((s) => {
      if (!alive) return;
      setSync(s);
      setPresence(transportPresence({ transport: presenceTransport, user, throttleMs: 100 }));
    });
    return () => {
      alive = false;
    };
  }, [user]);
  if (!sync || !presence) return null;
  // The adapter is extended with presence so the editor draws the other person's caret.
  const withPresence: OtSync = Object.assign(Object.create(Object.getPrototypeOf(sync)), sync, {
    presence,
  });
  return (
    <section className="pg-section" aria-label={user.name} data-client={user.id}>
      <h2>{user.name}</h2>
      <Editor
        preset="blocks"
        user={user}
        sync={withPresence}
        comments={storeFor(user.id)}
        statusBar
        theme="system"
        onReady={(editor) => {
          if (new URLSearchParams(location.search).has("diagnostics")) {
            window.__muharrir = { ...window.__muharrir, [user.id]: editor };
          }
        }}
      >
        <CommentsPanel
          label={`Comments, ${user.name}`}
          users={(id) => USERS.find((u) => u.id === id)}
        />
      </Editor>
    </section>
  );
}

function App(): React.JSX.Element {
  const [offlineBob, setOfflineBob] = useState(false);
  return (
    <Page
      title="Writing together"
      wide
      controls={
        <label>
          <input
            type="checkbox"
            checked={offlineBob}
            onChange={(e) => setOfflineBob(e.target.checked)}
          />{" "}
          Bob is offline
        </label>
      }
    >
      <div className="pg-pair">
        <Client user={USERS[0]} offline={false} />
        <Client user={USERS[1]} offline={offlineBob} />
      </div>
    </Page>
  );
}

// Test/debug hook: the shared server state.
(window as unknown as { __collab?: unknown }).__collab = { authority, records };

const container = document.getElementById("root");
if (container)
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
