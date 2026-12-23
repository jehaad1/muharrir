// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  createJournal,
  createMemoryAuthority,
  createSliceStore,
  type DocumentStore,
  hashJSON,
  type JSONObject,
  type JSONValue,
  type KeyValueStore,
  type MuharrirEditor,
  memoryDocumentStore,
  memoryKeyValue,
  openOtSync,
  verifiedDocumentStore,
} from "../src/index.ts";

const T = build.text;
const doc = (text: string): JSONObject => build.doc(build.p(T(text)));
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

describe("EC-STO-02 · journal torn write / checksum failure / newer schema", () => {
  it("skips torn and corrupt records, keeps newer-version records untouched and reports both", async () => {
    const store = memoryKeyValue();
    const j = createJournal({ store, docId: "a" });
    await j.write(doc("good"));
    await j.write(doc("second"));
    await j.write(doc("third"));
    const frame = (await store.get<JSONObject>("journal:a:1")) as JSONObject;
    await store.set("journal:a:1", { ...frame, body: String(frame["body"]).slice(0, -4) } as never); // torn tail
    const newer = { v: 2, seq: 99, at: Date.now(), kind: "delta", payload: "future format" };
    await store.set("journal:a:2", newer as never);
    const fresh = createJournal({ store, docId: "a" });
    const records = await fresh.list();
    expect(records).toHaveLength(1);
    expect(JSON.stringify(records[0]?.json)).toContain("good");
    expect(fresh.report()).toEqual({ corrupt: 1, newer: 1 });
    expect(await store.get("journal:a:2")).toEqual(newer); // never deleted, a rollback cannot destroy it
  });

  it("tells the host once that newer unsaved changes exist but cannot be restored here", async () => {
    const store = memoryKeyValue();
    await store.set("journal:d1:0", { v: 7, seq: 1, at: 1, body: "x" } as never);
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: doc("saved"),
      journal: { store, docId: "d1" },
    });
    const notices: string[] = [];
    e.on("notice", (n) => notices.push(n.code));
    e.mount(el);
    open.push(e);
    await e.recovery.check();
    await e.recovery.check();
    expect(notices.filter((c) => c === "journal.newer")).toHaveLength(1);
    expect(e.recovery.pending).toBeNull();
  });
});

describe("EC-STO-05 · store acknowledges a different hash than sent", () => {
  const liar = (): DocumentStore => {
    const inner = memoryDocumentStore();
    return {
      ...inner,
      async save(id, json, o) {
        const r = await inner.save(id, json, o);
        return r.ok ? { ...r, hash: "not-the-hash" } : r;
      },
    };
  };

  it("fails with E_SAVE_MISMATCH after one retry and reports each attempt", async () => {
    const seen: number[] = [];
    const store = verifiedDocumentStore(liar(), { onMismatch: (m) => seen.push(m.attempt) });
    const r = await store.save("d", doc("x"), { baseVersion: null, saveId: "s1" });
    expect(r.ok).toBe(false);
    expect(!r.ok && "error" in r && r.error.code).toBe("E_SAVE_MISMATCH");
    expect(seen).toEqual([1, 2]);
  });

  it("passes honest stores through untouched, and conflicts are not mismatches", async () => {
    const inner = memoryDocumentStore();
    const store = verifiedDocumentStore(inner);
    const first = await store.save("d", doc("x"), { baseVersion: null, saveId: "s1" });
    expect(first.ok).toBe(true);
    const stale = await store.save("d", doc("y"), { baseVersion: null, saveId: "s2" });
    expect(stale.ok).toBe(false);
    expect(!stale.ok && "conflict" in stale).toBe(true);
  });

  it("paranoid mode loads the document back and catches a store that reports the right hash but keeps something else", async () => {
    const inner = memoryDocumentStore();
    const lying: DocumentStore = {
      ...inner,
      async save(id, json, o) {
        const r = await inner.save(id, doc("what the store really kept"), o);
        return r.ok ? { ...r, hash: hashJSON(json) } : r;
      },
    };
    const trusting = await verifiedDocumentStore(lying).save("d", doc("sent"), {
      baseVersion: null,
      saveId: "a",
    });
    expect(trusting.ok).toBe(true); // the reported hash looks right: only a load-back can tell
    const paranoid = await verifiedDocumentStore(lying, { paranoid: true }).save(
      "d2",
      doc("sent"),
      {
        baseVersion: null,
        saveId: "b",
      },
    );
    expect(!paranoid.ok && "error" in paranoid && paranoid.error.code).toBe("E_SAVE_MISMATCH");
  });
});

describe("EC-STO-13 · slow storage never blocks typing", () => {
  it("typing completes while a journal write is in flight; writes coalesce and the newest content lands", async () => {
    const inner = memoryKeyValue();
    let writes = 0;
    let release: () => void = () => undefined;
    const slow: KeyValueStore = {
      ...inner,
      async set(key, value, options) {
        writes += 1;
        await new Promise<void>((r) => {
          release = r;
          setTimeout(r, 150);
        });
        await inner.set(key, value, options);
      },
    };
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: doc("start"),
      journal: { store: slow, docId: "slow", intervalMs: 5, minSnapshotMs: 5 },
      change: { idleMs: 5, maxWaitMs: 20 },
    });
    e.mount(el);
    open.push(e);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) {
      e.selection.set(1);
      e.tiptap.commands.insertContent("x");
      if (i % 20 === 0) await new Promise((r) => setTimeout(r, 12));
    }
    const typingMs = performance.now() - t0;
    expect(typingMs).toBeLessThan(1000); // never waited for the 150 ms writes
    await new Promise((r) => setTimeout(r, 600));
    release();
    expect(writes).toBeLessThan(15); // coalesced, not one write per change
    await e.recovery.flush();
    await new Promise((r) => setTimeout(r, 400));
    const latest = await createJournal({ store: inner, docId: "slow" }).latest();
    expect(JSON.stringify(latest?.json)).toContain("xxxxx");
  });
});

describe("EC-STO-14 · persisted slice shape changes", () => {
  const prefs = (
    store: KeyValueStore,
    version: number,
    migrate?: (v: JSONValue, from: number) => { n: number } | null,
  ) =>
    createSliceStore().slice<{ n: number }>({
      key: "prefs:x",
      initial: { n: 0 },
      persist: { store, version, ...(migrate ? { migrate } : {}) },
    });

  it("migrates an older persisted value (plain legacy values are version 0)", async () => {
    const store = memoryKeyValue();
    await store.set("prefs:x", { count: 5 });
    const slice = prefs(store, 2, (v, from) =>
      from === 0 ? { n: (v as { count: number }).count } : null,
    );
    await slice.hydrate();
    expect(slice.get()).toEqual({ n: 5 });
    slice.set({ n: 6 });
    await new Promise((r) => setTimeout(r, 0));
    expect(await store.get("prefs:x")).toEqual({ $v: 2, value: { n: 6 } });
    const again = prefs(store, 2);
    await again.hydrate();
    expect(again.get()).toEqual({ n: 6 });
  });

  it("resets to the default when there is no migration or the migration throws or refuses; never throws", async () => {
    for (const migrate of [
      undefined,
      () => null,
      () => {
        throw new Error("boom");
      },
    ]) {
      const store = memoryKeyValue();
      await store.set("prefs:x", { $v: 1, value: "old shape" });
      const slice = prefs(store, 2, migrate);
      await expect(slice.hydrate()).resolves.toBeUndefined();
      expect(slice.get()).toEqual({ n: 0 });
    }
  });

  it("a failing store keeps the in-memory value", async () => {
    const broken: KeyValueStore = {
      ...memoryKeyValue(),
      get: async () => {
        throw new Error("blocked");
      },
    };
    const slice = prefs(broken, 1);
    await expect(slice.hydrate()).resolves.toBeUndefined();
    expect(slice.get()).toEqual({ n: 0 });
  });
});

describe("EC-STO-17 · journal while collaboration is active", () => {
  it("does not journal (the sync adapter owns persistence): nothing is written, recovery stays empty", async () => {
    const engine = createContentEngine({ preset: "blocks" });
    const authority = createMemoryAuthority(
      engine.compiled.schema,
      engine.load(doc("shared")).json,
    );
    const sync = await openOtSync({
      transport: authority,
      clientId: "c1",
      retryMs: { min: 5, max: 20 },
    });
    const writes: string[] = [];
    const inner = memoryKeyValue();
    const spy: KeyValueStore = {
      ...inner,
      async set(k, v, o) {
        writes.push(k);
        await inner.set(k, v, o);
      },
    };
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      sync,
      journal: { store: spy, docId: "collab", intervalMs: 5, minSnapshotMs: 5 },
      change: { idleMs: 5, maxWaitMs: 10 },
    });
    e.mount(el);
    open.push(e);
    e.selection.set(1);
    e.tiptap.commands.insertContent("typed");
    await e.sync?.flush();
    await new Promise((r) => setTimeout(r, 100));
    await e.recovery.flush();
    expect(writes).toEqual([]);
    expect(e.recovery.pending).toBeNull();
    expect(e.sync?.status.getSnapshot()).toBeDefined(); // status stays exposed through the adapter
  });
});

describe("EC-STO-21 · clock skew affects retention, never correctness", () => {
  it("a clock that runs backwards keeps records readable and ordered by seq; a jump forward only expires them", async () => {
    let now = 10_000_000;
    const store = memoryKeyValue();
    const j = createJournal({ store, docId: "a", clock: { now: () => now }, maxAgeDays: 1 });
    await j.write(doc("one"));
    now -= 3_600_000; // the clock went back an hour
    await j.write(doc("two"));
    const records = await createJournal({
      store,
      docId: "a",
      clock: { now: () => now },
      maxAgeDays: 1,
    }).list();
    expect(records.map((r) => r.seq)).toEqual([1, 0]); // seq, not wall time, decides "newest"
    expect(JSON.stringify(records[0]?.json)).toContain("two");
    now += 3 * 86_400_000; // and then a big jump forward
    expect(
      await createJournal({ store, docId: "a", clock: { now: () => now }, maxAgeDays: 1 }).list(),
    ).toHaveLength(0);
  });

  it("memory TTLs follow the injected clock: a backwards step never makes an entry unreadable", async () => {
    let now = 5_000;
    const kv = memoryKeyValue({ now: () => now });
    await kv.set("k", 1, { ttlMs: 1000 });
    now -= 10_000;
    expect(await kv.get("k")).toBe(1);
    now += 20_000;
    expect(await kv.get("k")).toBeNull();
  });
});
