import { type ConvexSyncApi, convexSync } from "@muharrir/collab";
import { build, createEditor, type MuharrirEditor } from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import { createSyncModel, DEFAULT_LIMITS, memorySyncStore, SyncRejected } from "../convex/model.ts";

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The model as the `ConvexSyncApi` a client binds, with a watch channel like a `useQuery` subscription. */
function serve(limits = DEFAULT_LIMITS) {
  const store = memorySyncStore();
  const model = createSyncModel(store, limits);
  const watchers = new Set<() => void>();
  const api: ConvexSyncApi = {
    create: model.create,
    getSnapshot: model.getSnapshot,
    submitSnapshot: model.submitSnapshot,
    getSteps: model.getSteps,
    async submitSteps(version, steps, clientId) {
      const out = await model.submitSteps(version, steps, clientId);
      if (out.status === "synced") for (const w of [...watchers]) w();
      return out;
    },
    watch(cb) {
      watchers.add(cb);
      return () => watchers.delete(cb);
    },
  };
  return { store, model, api };
}

/** Let every client push, pull and rebase until nothing is pending. */
async function settle(...clients: MuharrirEditor[]): Promise<void> {
  for (let round = 0; round < 8; round++) {
    await Promise.all(clients.map((e) => e.sync?.flush().catch(() => undefined)));
    await sleep(15);
  }
}

const editors: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy();
  document.body.replaceChildren();
});

async function client(api: ConvexSyncApi, snapshotEvery = 0): Promise<MuharrirEditor> {
  const sync = await convexSync({
    api,
    retryMs: { min: 5, max: 20 },
    snapshotEvery,
    initialContent: build.doc(build.p(build.text("hello"))),
  });
  const editor = createEditor({ preset: "blocks", sync, content: sync.initial ?? undefined });
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  editors.push(editor);
  return editor;
}

describe("EC-SYN-02 · the reference backend's rules", () => {
  it("create is idempotent: racing creators leave exactly one document, the first content wins", async () => {
    const { store, model } = serve();
    await Promise.all([model.create('{"v":1}'), model.create('{"v":2}'), model.create('{"v":3}')]);
    expect((await model.getSnapshot())?.content).toBe('{"v":1}');
    expect(await store.latestVersion()).toBe(0);
  });

  it("appends only on top of the head: a stale version is told to rebase and nothing is written", async () => {
    const { store, model } = serve();
    await model.create("{}");
    expect(await model.submitSteps(0, ['{"a":1}'], "A")).toEqual({ status: "synced" });
    expect(await model.submitSteps(0, ['{"b":1}'], "B")).toEqual({ status: "needs-rebase" });
    expect(await model.submitSteps(5, ['{"b":1}'], "B")).toEqual({ status: "needs-rebase" });
    expect(store.log).toHaveLength(1);
    expect(await model.submitSteps(1, ['{"b":1}', '{"b":2}'], "B")).toEqual({ status: "synced" });
    expect(await model.getSteps(1)).toEqual({
      steps: ['{"b":1}', '{"b":2}'],
      clientIds: ["B", "B"],
    });
    expect(await model.getSteps(0)).toMatchObject({ clientIds: ["A", "B", "B"] });
  });

  it("snapshots only move forward and never claim a version the log has not reached", async () => {
    const { model } = serve();
    await model.create('{"s":0}');
    await model.submitSteps(0, ["{}", "{}", "{}"], "A");
    await model.submitSnapshot(2, '{"s":2}');
    expect((await model.getSnapshot())?.version).toBe(2);
    await model.submitSnapshot(1, '{"s":1}'); // older: ignored
    await model.submitSnapshot(99, '{"s":99}'); // from the future: ignored
    expect(await model.getSnapshot()).toEqual({ content: '{"s":2}', version: 2 });
  });

  it("rejects what no honest client sends: invalid JSON, oversized steps, step floods, bad client ids", async () => {
    const { store, model } = serve({
      maxStepsPerSubmit: 3,
      maxStepBytes: 20,
      maxSnapshotBytes: 50,
    });
    await model.create("{}");
    const code = (p: Promise<unknown>): Promise<string> =>
      p.then(
        () => "accepted",
        (e: unknown) => (e instanceof SyncRejected ? e.code : "other"),
      );
    expect(await code(model.submitSteps(0, ["not json"], "A"))).toBe("invalid-json");
    expect(await code(model.submitSteps(0, [`"${"x".repeat(40)}"`], "A"))).toBe("too-large");
    expect(await code(model.submitSteps(0, ["{}", "{}", "{}", "{}"], "A"))).toBe("too-many-steps");
    expect(await code(model.submitSteps(0, ["{}"], ""))).toBe("bad-client");
    expect(await code(model.submitSteps(0, ["{}"], "x".repeat(65)))).toBe("bad-client");
    expect(await code(model.submitSnapshot(0, "x".repeat(60)))).toBe("too-large");
    expect(store.log).toHaveLength(0);
  });
});

describe("EC-SYN-02 · real convexSync clients on the reference backend", () => {
  it("two clients typing at the same time converge on one document, and a late joiner reads it", async () => {
    const { api } = serve();
    const [a, b] = await Promise.all([client(api), client(api)]);
    a.selection.set(2);
    a.tiptap.commands.insertContent("A");
    b.selection.set(b.tiptap.state.doc.content.size - 1);
    b.tiptap.commands.insertContent("B");
    await settle(a, b);
    expect(a.getText()).toBe(b.getText());
    expect(a.getText()).toContain("A");
    expect(a.getText()).toContain("B");
    const late = await client(api);
    await settle(a, b, late);
    expect(late.getText()).toBe(a.getText());
    expect(JSON.stringify(late.getJSON({ compact: false }))).toBe(
      JSON.stringify(a.getJSON({ compact: false })),
    ); // identical block ids too: the creator's seed decided them once
  });

  it("compaction snapshots keep a joiner's catch-up short without changing the result", async () => {
    const { api, model } = serve();
    const a = await client(api, 3);
    for (let i = 0; i < 8; i++) {
      a.selection.set(2);
      a.tiptap.commands.insertContent(String(i));
      await settle(a);
    }
    await settle(a);
    expect((await model.getSnapshot())?.version ?? 0).toBeGreaterThan(0);
    const late = await client(api);
    await settle(a, late);
    expect(late.getText()).toBe(a.getText());
  });
});
