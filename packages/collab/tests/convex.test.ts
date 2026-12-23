// @vitest-environment jsdom
import { build, createEditor, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { Step } from "@tiptap/pm/transform";
import { afterEach, describe, expect, it } from "vitest";
import { type ConvexSyncApi, convexSync, EMPTY_MUHARRIR_DOC } from "../src/index.ts";

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const T = build.text;

/** A blind server like the Convex component: an opaque step log + snapshot, no schema. */
function fakeServer(options: { failFirst?: number; latencyMs?: number } = {}): {
  api(who?: string): ConvexSyncApi;
  readonly log: string[];
  readonly authors: string[];
  readonly calls: Record<string, number>;
  snapshots(): { version: number; content: string }[];
  created(): number;
} {
  const log: string[] = [];
  const authors: string[] = [];
  const snaps: { version: number; content: string }[] = [];
  const watchers = new Set<() => void>();
  const calls: Record<string, number> = {};
  let failures = options.failFirst ?? 0;
  let creates = 0;
  const hit = async (name: string): Promise<void> => {
    calls[name] = (calls[name] ?? 0) + 1;
    if (options.latencyMs) await sleep(options.latencyMs);
    if (failures > 0 && name === "submitSteps") {
      failures--;
      throw new Error("network down");
    }
  };
  return {
    log,
    authors,
    calls,
    snapshots: () => snaps,
    created: () => creates,
    api: () => ({
      async create(content) {
        await hit("create");
        if (snaps.length === 0) {
          snaps.push({ version: 0, content });
          creates++;
        }
      },
      async getSnapshot() {
        await hit("getSnapshot");
        const latest = snaps[snaps.length - 1];
        return latest ?? null;
      },
      async submitSnapshot(version, content) {
        await hit("submitSnapshot");
        if (version > (snaps[snaps.length - 1]?.version ?? -1)) snaps.push({ version, content });
      },
      async getSteps(version) {
        await hit("getSteps");
        return { steps: log.slice(version), clientIds: authors.slice(version) };
      },
      async submitSteps(version, steps, clientId) {
        await hit("submitSteps");
        if (version !== log.length) return { status: "needs-rebase" as const };
        for (const s of steps) {
          log.push(s);
          authors.push(clientId);
        }
        for (const w of [...watchers]) w();
        return { status: "synced" as const };
      },
      watch(onChange) {
        watchers.add(onChange);
        return () => watchers.delete(onChange);
      },
    }),
  };
}

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

async function client(
  api: ConvexSyncApi,
  extra: {
    initialContent?: JSONObject;
    snapshotEvery?: number;
    onSyncError?: (e: unknown) => void;
  } = {},
): Promise<MuharrirEditor> {
  const sync = await convexSync({
    api,
    retryMs: { min: 5, max: 20 },
    snapshotEvery: 0,
    ...extra,
  });
  const editor = createEditor({
    preset: "blocks",
    sync,
    content: sync.initial ?? EMPTY_MUHARRIR_DOC,
  });
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  open.push(editor);
  return editor;
}
const canon = (e: MuharrirEditor): string => JSON.stringify(e.getJSON({ compact: false }));
async function settle(...editors: MuharrirEditor[]): Promise<void> {
  for (let round = 0; round < 8; round++) {
    await Promise.all(editors.map((e) => e.sync?.flush().catch(() => undefined)));
    await sleep(15);
  }
}
const type = (e: MuharrirEditor, text: string): void => {
  e.selection.set(e.tiptap.state.doc.content.size - 1);
  e.tiptap.commands.insertContent(text);
};

describe("convexSync contract (fake SyncApi)", () => {
  it("two clients converge through a blind step log", async () => {
    const server = fakeServer();
    const a = await client(server.api(), { initialContent: build.doc(build.p(T("start"))) });
    const b = await client(server.api());
    type(a, " A");
    type(b, " B");
    await settle(a, b);
    expect(canon(a)).toBe(canon(b));
    expect(a.getText()).toContain("A");
    expect(a.getText()).toContain("B");
    expect(server.log.length).toBeGreaterThan(0);
    // steps are opaque JSON strings: the server never parsed a schema
    expect(() => JSON.parse(server.log[0] ?? "")).not.toThrow();
  });

  it("needs-rebase: a stale submit pulls, rebases and resubmits", async () => {
    const server = fakeServer({ latencyMs: 2 });
    const a = await client(server.api(), { initialContent: build.doc(build.p(T("x"))) });
    const b = await client(server.api());
    for (let i = 0; i < 5; i++) {
      type(a, `a${i}`);
      type(b, `b${i}`);
    }
    await settle(a, b);
    expect(canon(a)).toBe(canon(b));
    const text = a.getText();
    for (let i = 0; i < 5; i++) {
      expect(text).toContain(`a${i}`);
      expect(text).toContain(`b${i}`);
    }
  });

  it("transient failures are retried and reported through onSyncError", async () => {
    const server = fakeServer({ failFirst: 3 });
    const errors: unknown[] = [];
    const a = await client(server.api(), {
      initialContent: build.doc(build.p(T("hello"))),
      onSyncError: (e) => errors.push(e),
    });
    const b = await client(server.api());
    type(a, " world");
    await settle(a, b);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(a.sync?.status.getSnapshot()).toBe("synced");
    expect(canon(a)).toBe(canon(b));
    expect(b.getText()).toContain("world");
  });

  it("EC-SYN-05 (Convex) a revoked permission locks the editor, keeps the unsent text and is reported once", async () => {
    const server = fakeServer();
    const errors: unknown[] = [];
    const api = server.api();
    const a = await client(
      {
        ...api,
        submitSteps: () => Promise.reject(Object.assign(new Error("forbidden"), { status: 403 })),
      },
      { initialContent: build.doc(build.p(T("hello"))), onSyncError: (e) => errors.push(e) },
    );
    type(a, " UNSENT");
    await sleep(60);
    expect(a.mode).toBe("readOnly");
    expect(a.getText()).toContain("UNSENT");
    expect(a.sync?.status.getSnapshot()).toBe("error");
    expect(errors).toHaveLength(1); // not once by the transport and again by the client
  });

  it("EC-SYN-02 (Convex) five clients race to create the document: exactly one copy", async () => {
    const server = fakeServer({ latencyMs: 3 });
    const seed = build.doc(build.p(T("only once")));
    const editors = await Promise.all(
      Array.from({ length: 5 }, () => client(server.api(), { initialContent: seed })),
    );
    await settle(...editors);
    expect(server.created()).toBe(1);
    for (const e of editors) expect(e.getText()).toBe("only once");
  });

  it("compaction: snapshots are submitted and a late joiner loads snapshot + remaining steps", async () => {
    const server = fakeServer();
    const a = await client(server.api(), {
      initialContent: build.doc(build.p(T("base"))),
      snapshotEvery: 3,
    });
    for (let i = 0; i < 6; i++) {
      type(a, `.${i}`);
      await settle(a);
    }
    expect(server.snapshots().length).toBeGreaterThan(1);
    const late = await client(server.api());
    await settle(a, late);
    expect(canon(late)).toBe(canon(a));
    expect(late.getText()).toContain(".5");
  });

  it("EC-SYN-04 (Convex) a snapshot holds exactly the steps of its version, however often one is made", async () => {
    const server = fakeServer();
    const start = build.doc(build.p(T("start")));
    const a = await client(server.api(), { initialContent: start, snapshotEvery: 2 });
    const b = await client(server.api(), { snapshotEvery: 2 });
    for (let i = 0; i < 12; i++) {
      // Straight in, without moving the caret first: the next thing the adapter hears of is the change itself.
      const e = i % 2 ? a : b;
      e.tiptap.commands.insertContentAt(e.tiptap.state.doc.content.size - 1, ` ${i}`);
      await sleep(i % 3 ? 4 : 20);
    }
    await settle(a, b);
    const snaps = server.snapshots();
    expect(snaps.length).toBeGreaterThan(2);
    // Replayed by a plain client of the log: version by version.
    const { schema } = a.tiptap.state;
    const states = [schema.nodeFromJSON(JSON.parse(snaps[0]?.content ?? "")).toJSON()];
    for (const step of server.log) {
      const before = schema.nodeFromJSON(states[states.length - 1]);
      states.push(Step.fromJSON(schema, JSON.parse(step)).apply(before).doc?.toJSON());
    }
    for (const { version, content } of snaps)
      expect(schema.nodeFromJSON(JSON.parse(content)).toJSON(), `version ${version}`).toEqual(
        states[version],
      );
  });

  it("a destroyed editor stops talking to the server", async () => {
    const server = fakeServer();
    const a = await client(server.api(), { initialContent: build.doc(build.p(T("x"))) });
    await settle(a);
    a.destroy();
    const before = server.calls["getSteps"] ?? 0;
    const b = await client(server.api());
    type(b, "y");
    await settle(b);
    await sleep(30);
    expect((server.calls["getSteps"] ?? 0) - before).toBeLessThan(40);
  });
});
