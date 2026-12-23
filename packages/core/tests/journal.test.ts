// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  build,
  createEditor,
  createJournal,
  type JSONObject,
  type KeyValueStore,
  type MuharrirEditor,
  memoryKeyValue,
} from "../src/index.ts";

const T = build.text;
const doc = (...t: string[]): JSONObject => build.doc(...t.map((x) => build.p(T(x))));
const open: MuharrirEditor[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function mk(
  store: KeyValueStore,
  content = doc("saved"),
  docId = "d1",
  extra = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content, journal: { store, docId, ...extra } });
  e.mount(el);
  open.push(e);
  return e;
}

describe("journal (write-ahead snapshots)", () => {
  it("EC-STO rotates slots, newest wins, identical snapshots are skipped", async () => {
    const j = createJournal({ store: memoryKeyValue(), docId: "a" });
    expect((await j.write(doc("one"))).ok).toBe(true);
    expect(await j.write(doc("one"))).toEqual({ ok: false, reason: "unchanged" });
    for (const t of ["two", "three", "four"]) await j.write(doc(t));
    const records = await j.list();
    expect(records).toHaveLength(3); // three rotating slots
    expect(JSON.stringify(records[0]?.json)).toContain("four");
    expect(records[0]?.seq).toBeGreaterThan(records[1]?.seq ?? 99);
  });

  it("EC-STO a torn or tampered record is ignored, never restored", async () => {
    const store = memoryKeyValue();
    const j = createJournal({ store, docId: "a" });
    await j.write(doc("good"));
    await j.write(doc("newer"));
    const key = "journal:a:1";
    const frame = (await store.get<JSONObject>(key)) as JSONObject;
    await store.set(key, { ...frame, body: String(frame["body"]).slice(0, -5) } as never); // torn tail
    const records = await createJournal({ store, docId: "a" }).list();
    expect(records).toHaveLength(1);
    expect(JSON.stringify(records[0]?.json)).toContain("good");
    await store.set("journal:a:0", {
      v: 1,
      seq: 9,
      at: 0,
      base: null,
      len: 3,
      check: "x",
      body: "{}}",
    } as never);
    expect((await createJournal({ store, docId: "a" }).list()).length).toBe(0);
  });

  it("EC-STO-06 old records expire, oversize snapshots are skipped, quota errors degrade to memory once", async () => {
    let now = 1_000_000;
    const store = memoryKeyValue();
    const j = createJournal({
      store,
      docId: "a",
      clock: { now: () => now },
      maxAgeDays: 1,
      maxBytes: 200,
    });
    expect((await j.write(doc("x".repeat(500)))).ok).toBe(false);
    await j.write(doc("small"));
    now += 2 * 86_400_000;
    expect(await j.list()).toHaveLength(0);

    const failing: KeyValueStore = {
      ...memoryKeyValue(),
      set: () => Promise.reject(new Error("QuotaExceededError")),
    };
    const onDegraded = vi.fn();
    const q = createJournal({ store: failing, docId: "q", onDegraded });
    expect((await q.write(doc("still works"))).ok).toBe(true);
    await q.write(doc("again"));
    expect(q.degraded).toBe(true);
    expect(onDegraded).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((await q.latest())?.json)).toContain("again");
  });
});

describe("editor recovery", () => {
  it("snapshots after the idle interval, never on the keystroke path", async () => {
    vi.useFakeTimers();
    const store = memoryKeyValue();
    const e = mk(store, doc("saved"), "d1", { intervalMs: 1000, minSnapshotMs: 1000 });
    const set = vi.spyOn(store, "set");
    e.selection.set(3);
    e.commands.insertText("X");
    expect(set).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400 + 1000 + 50); // change scheduler idle + journal idle
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("recovers unsaved changes after a reload: Restore is one undo step, Dismiss forgets, markSaved clears", async () => {
    const store = memoryKeyValue();
    const first = mk(store);
    first.selection.set(3);
    first.commands.insertText("EDIT");
    await first.recovery.flush(); // what pagehide does
    first.destroy();

    const second = mk(store);
    const events: unknown[] = [];
    second.on("recovery", (r) => events.push(r));
    const found = await second.recovery.check();
    expect(found).toMatchObject({ blocks: 1 });
    expect(second.getText()).toBe("saved"); // never auto-applied
    expect(await second.recovery.restore()).toBe(true);
    expect(second.getText()).toContain("EDIT");
    expect(second.dirty).toBe(true);
    second.commands.undo();
    expect(second.getText()).toBe("saved"); // one undo step

    await second.recovery.discard();
    expect(await second.recovery.check()).toBeNull();

    second.selection.set(3);
    second.commands.insertText("Z");
    await second.recovery.flush();
    second.markSaved();
    await Promise.resolve();
    expect(await createJournal({ store, docId: "d1" }).latest()).toBeNull();
  });

  it("a snapshot identical to the loaded document is not 'unsaved changes'; documents are isolated by docId", async () => {
    const store = memoryKeyValue();
    const a = mk(store, doc("same"), "a");
    await a.recovery.flush();
    a.destroy();
    expect(await mk(store, doc("same"), "a").recovery.check()).toBeNull();
    expect(await mk(store, doc("other"), "b").recovery.check()).toBeNull();
  });

  it("a pristine document never supersedes a recovered snapshot; returning to the saved content drops snapshots", async () => {
    vi.useFakeTimers();
    const store = memoryKeyValue();
    const first = mk(store, doc("saved"), "d1", { intervalMs: 50, minSnapshotMs: 50 });
    first.selection.set(3);
    first.commands.insertText("EDIT");
    await first.recovery.flush();
    first.destroy();
    const second = mk(store, doc("saved"), "d1", { intervalMs: 50, minSnapshotMs: 50 });
    // A change event with unchanged content (e.g. id repair after load) must not push the recovery data out.
    second.selection.set(3);
    second.commands.insertText("Q");
    second.commands.undo();
    await vi.advanceTimersByTimeAsync(2000);
    expect(second.recovery.pending).not.toBeNull();
    expect(JSON.stringify((await createJournal({ store, docId: "d1" }).latest())?.json)).toContain(
      "EDIT",
    );
    // Dismiss, edit and undo back to the saved content: nothing is left to recover.
    await second.recovery.discard();
    second.selection.set(3);
    second.commands.insertText("Z");
    await second.recovery.flush();
    expect(await createJournal({ store, docId: "d1" }).latest()).not.toBeNull();
    second.commands.undo();
    await second.recovery.flush();
    expect(await createJournal({ store, docId: "d1" }).latest()).toBeNull();
  });

  it("without a journal option the API is inert", async () => {
    const e = createEditor({ preset: "blocks" });
    expect(await e.recovery.check()).toBeNull();
    expect(await e.recovery.restore()).toBe(false);
    e.destroy();
  });
});
