import "@muharrir/styles/muharrir.css";
import "./app.css";
import type { JSONObject, JSONValue, UploadMeta } from "@muharrir/core";
import { build } from "@muharrir/core";
import {
  checkDomProps,
  createSnapshotClient,
  type DomChangeMeta,
  type DomEditorHandle,
  type DomEvent,
} from "@muharrir/expo";
import { DomEditor } from "@muharrir/expo/dom";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

/**
 * A stand-in for the native side of an Expo DOM component: the editor below only receives what Expo would let
 * through (JSON props, async actions whose arguments and results are JSON round-tripped), and every native call is
 * logged on `window.__native` for the e2e tests.
 */
declare global {
  interface Window {
    __native?: {
      log: { action: string; args: JSONValue }[];
      snapshot(): Promise<JSONObject>;
      problems: readonly { path: string; kind: string }[];
      handle(): DomEditorHandle | null;
    };
  }
}

const params = new URLSearchParams(location.search);
const rtl = params.get("rtl") !== null;
const safe = Number(params.get("safe") ?? 0) || 0;

const roundTrip = <T,>(value: T): T => JSON.parse(JSON.stringify(value ?? null)) as T; // as-ok: the bridge is JSON

const PEOPLE = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "ليلى أحمد"];

// The native side lives outside React: StrictMode would otherwise build two of them and the logs would diverge.
const handleRef: { current: DomEditorHandle | null } = { current: null };
const eventListeners = new Set<(name: string) => void>();
const log: { action: string; args: JSONValue }[] = [];
const client = createSnapshotClient({ send: (id) => handleRef.current?.requestSnapshot(id) });
const record = (action: string, args: JSONValue): void =>
  void log.push({ action, args: roundTrip(args) });
const native = {
  onChange: async (json: JSONObject, meta: DomChangeMeta): Promise<void> => {
    record("onChange", { json, meta: { ...meta } });
  },
  searchUsers: async (q: string) => {
    record("searchUsers", q);
    return roundTrip(
      PEOPLE.filter((n) => n.toLowerCase().includes(q.toLowerCase())).map((n) => ({
        id: `u-${n}`,
        label: n,
      })),
    );
  },
  signUpload: async (meta: UploadMeta) => {
    record("signUpload", { ...meta });
    return { url: "https://upload.invalid/put", publicUrl: "https://cdn.invalid/x" };
  },
  getAuthToken: async () => "token",
  onEvent: (e: DomEvent): void => {
    client.handle(roundTrip(e));
    for (const listener of eventListeners) listener(e.name);
  },
};
window.__native = {
  log,
  snapshot: () => client.request(),
  problems: checkDomProps({ ...native, preset: "blocks" }),
  handle: () => handleRef.current,
};

function App(): React.JSX.Element {
  const [events, setEvents] = useState<string[]>([]);
  useEffect(() => {
    const listener = (name: string): void => setEvents((all) => [...all.slice(-9), name]);
    eventListeners.add(listener);
    return () => void eventListeners.delete(listener);
  }, []);
  const content = useMemo(
    () =>
      build.doc(
        build.h(1, build.text(rtl ? "ملاحظات" : "Native notes")),
        build.p(build.text(rtl ? "ابدأ" : "Start here")),
      ),
    [],
  );
  return (
    <main className="pg-shell" lang={rtl ? "ar" : "en"} dir={rtl ? "rtl" : "ltr"}>
      <div className="pg-doc">
        <DomEditor
          ref={handleRef}
          preset="blocks"
          content={content}
          documentKey="doc-1"
          locale={rtl ? "ar" : "en"}
          theme="light"
          safeArea={{ top: 0, right: 0, bottom: safe, left: 0 }}
          {...native}
        />
      </div>
      <output className="pg-out" aria-label="events">
        {events.join(",")}
      </output>
    </main>
  );
}

const container = document.getElementById("root");
if (container)
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
