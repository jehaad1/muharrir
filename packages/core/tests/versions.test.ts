// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  createMemoryVersionStore,
  createSaveQueue,
  diffDocs,
  diffText,
  docHash,
  type JSONObject,
  type MuharrirEditor,
  restoreVersion,
  saveVersion,
} from "../src/index.ts";

const T = build.text;
const engine = createContentEngine({ preset: "blocks" });
const doc = (...children: JSONObject[]): JSONObject => engine.load(build.doc(...children)).json;
const blockId = (d: JSONObject, i: number): string => {
  const content = d["content"] as { attrs: { id: string } }[];
  return content[i]?.attrs.id ?? "";
};
const withText = (d: JSONObject, i: number, text: string): JSONObject => {
  const content = (d["content"] as JSONObject[]).map((b, n) =>
    n === i ? ({ ...b, content: [{ type: "text", text }] } as JSONObject) : b,
  );
  return { ...d, content };
};

describe("diffDocs", () => {
  it("EC-VER-01 matches by id: an edit is `changed` with a word diff", () => {
    const a = doc(build.p(T("the quick brown fox")), build.p(T("second")));
    const b = withText(a, 0, "the slow brown fox");
    const diff = diffDocs(a, b);
    expect(diff).toHaveLength(1);
    const d = diff[0];
    expect(d?.kind).toBe("changed");
    if (d?.kind !== "changed") throw new Error("expected changed");
    expect(d.id).toBe(blockId(a, 0));
    expect(d.text?.filter((t) => t.op !== "equal")).toEqual([
      { op: "delete", text: "quick" },
      { op: "insert", text: "slow" },
    ]);
    expect(d.structural).toBe(false);
    expect(diffDocs(a, a)).toEqual([]);
  });

  it("EC-VER-01 added and removed blocks keep their positions", () => {
    const a = doc(build.p(T("one")), build.p(T("two")), build.p(T("three")));
    const b: JSONObject = {
      ...a,
      content: [
        ...(a["content"] as JSONObject[]).slice(0, 1),
        build.p(T("new")),
        ...(a["content"] as JSONObject[]).slice(2),
      ],
    };
    const kinds = diffDocs(a, b).map((d) => d.kind);
    expect(kinds.sort()).toEqual(["added", "removed"]);
  });

  it("EC-VER-02 without ids: exact blocks match by content, edited neighbors pair by type", () => {
    const strip = (d: JSONObject): JSONObject =>
      JSON.parse(
        JSON.stringify(d)
          .replace(/"id":"[^"]+",?/g, "")
          .replace(/,}/g, "}"),
      );
    const a = strip(doc(build.p(T("keep me")), build.p(T("edit me please")), build.p(T("tail"))));
    const b = strip(doc(build.p(T("keep me")), build.p(T("edit me kindly")), build.p(T("tail"))));
    const diff = diffDocs(a, b);
    expect(diff.map((d) => d.kind)).toEqual(["changed"]);
  });

  it("EC-VER-03 reordering reports only the moved block", () => {
    const a = doc(build.p(T("a1")), build.p(T("b2")), build.p(T("c3")), build.p(T("d4")));
    const [x, y, z, w] = a["content"] as [JSONObject, JSONObject, JSONObject, JSONObject];
    const b: JSONObject = { ...a, content: [x, z, w, y] };
    const diff = diffDocs(a, b);
    expect(diff).toHaveLength(1);
    expect(diff[0]).toMatchObject({ kind: "moved", id: blockId(a, 1), from: 1, to: 3 });
  });

  it("changed attrs and structure are reported", () => {
    const a = doc(build.h(2, T("Title")), build.ul([T("x")]));
    const content = a["content"] as JSONObject[];
    const heading = content[0] as { attrs: Record<string, unknown> };
    const list = content[1] as JSONObject;
    const b: JSONObject = {
      ...a,
      content: [
        { ...content[0], attrs: { ...heading.attrs, level: 3 } },
        {
          ...list,
          content: [
            ...(list["content"] as JSONObject[]),
            { type: "listItem", content: [build.p(T("y"))] },
          ],
        },
      ],
    };
    const diff = diffDocs(a, b);
    const attrs = diff.find((d) => d.kind === "changed" && d.id === blockId(a, 0));
    expect(attrs).toMatchObject({ attrs: ["level"], text: null });
    const structure = diff.find((d) => d.kind === "changed" && d.id === blockId(a, 1));
    expect(structure).toMatchObject({ structural: true });
  });

  it("EC-VER-04 word diff respects Arabic words, CJK and emoji", () => {
    const ops = diffText("مرحبا بالعالم الجميل", "مرحبا بالعالم الرائع");
    expect(ops.filter((o) => o.op !== "equal").map((o) => o.text)).toEqual(["الجميل", "الرائع"]);
    const emoji = diffText("family 👨‍👩‍👧 trip", "family 👨‍👩‍👦 trip");
    expect(
      emoji.filter((o) => o.op !== "equal").every((o) => !/[\uD800-\uDBFF]$/.test(o.text)),
    ).toBe(true);
    expect(diffText("", "")).toEqual([]);
  });

  it("EC-VER-05 huge text stays fast (prefix/suffix trim, LCS budget)", () => {
    const words = (n: number, tag: string): string =>
      Array.from({ length: n }, (_, i) => `${tag}${i}`).join(" ");
    const a = words(8000, "a");
    const b = words(8000, "b");
    const t0 = performance.now();
    const ops = diffText(a, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(ops.map((o) => o.op)).toEqual(["delete", "insert"]);
    const edited = `${a} tail`;
    expect(diffText(a, edited).map((o) => o.op)).toEqual(["equal", "insert"]);
  });

  it("docHash is stable across key order, compact vs full JSON", () => {
    const e = createEditor({ preset: "blocks", content: build.doc(build.p(T("hello"))) });
    expect(engine.hash(e.getJSON())).toBe(engine.hash(e.getJSON({ compact: false })));
    expect(docHash({ b: 1, a: 2 })).toBe(docHash({ a: 2, b: 1 }));
    expect(docHash({ a: 1 })).not.toBe(docHash({ a: 2 }));
    e.destroy();
  });
});

describe("versions", () => {
  const made: MuharrirEditor[] = [];
  afterEach(() => {
    for (const e of made.splice(0)) e.destroy();
  });

  it("EC-VER-06 restore is one transaction, keeps undo, and snapshots the current content first", async () => {
    const store = createMemoryVersionStore();
    const e = createEditor({ preset: "blocks", content: build.doc(build.p(T("version one"))) });
    made.push(e);
    const v1 = await saveVersion(e, store, { label: "one" });
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    e.tiptap.commands.insertContent(" and more");
    expect(e.getText()).toContain("and more");
    const restored = await restoreVersion(e, store, v1.id);
    expect(restored.ok).toBe(true);
    expect(e.getText()).toBe("version one");
    const list = await store.list();
    expect(list[0]?.label).toBe("Before restore");
    e.commands.undo(); // one step back to the pre-restore state
    expect(e.getText()).toContain("and more");
    expect((await restoreVersion(e, store, "nope")).ok).toBe(false);
  });

  it("memory store skips unlabelled duplicates and lists newest first", async () => {
    const store = createMemoryVersionStore({ clock: () => 1 });
    const json = doc(build.p(T("same")));
    const a = await store.save({ json });
    const b = await store.save({ json });
    expect(b.id).toBe(a.id);
    const c = await store.save({ json, label: "tagged" });
    expect(c.id).not.toBe(a.id);
    expect((await store.list()).map((v) => v.label)).toEqual(["tagged", null]);
  });
});

describe("createSaveQueue", () => {
  const manual = (): {
    timers: { setTimeout(fn: () => void, ms: number): number; clearTimeout(h: unknown): void };
    run(): void;
    delays: number[];
  } => {
    let next = 1;
    const jobs = new Map<number, () => void>();
    const delays: number[] = [];
    return {
      timers: {
        setTimeout: (fn, ms) => {
          const id = next++;
          jobs.set(id, fn);
          delays.push(ms);
          return id;
        },
        clearTimeout: (h) => void jobs.delete(h as number),
      },
      run() {
        const due = [...jobs.entries()];
        jobs.clear();
        for (const [, fn] of due) fn();
      },
      delays,
    };
  };
  const tick = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it("EC-SAV-01 coalesces: latest wins, one in flight, ordered", async () => {
    const t = manual();
    const saved: number[] = [];
    let release: () => void = () => undefined;
    let inFlight = 0;
    let maxInFlight = 0;
    const q = createSaveQueue<string>({
      timers: t.timers,
      save: async (_v, { version }) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise<void>((r) => {
          release = r;
        });
        saved.push(version);
        inFlight--;
      },
    });
    q.push("a", 1);
    t.run();
    await tick();
    q.push("b", 2);
    q.push("c", 3);
    q.push("old", 2); // stale: ignored
    release();
    await tick();
    expect(saved).toEqual([1]);
    release();
    await tick();
    expect(saved).toEqual([1, 3]);
    expect(maxInFlight).toBe(1);
    expect(q.status.getSnapshot()).toBe("saved");
    expect(q.pending.getSnapshot()).toBe(0);
    expect(q.savedVersion()).toBe(3);
  });

  it("EC-SAV-02 retries with backoff, then reports error; flush retries", async () => {
    const t = manual();
    let calls = 0;
    let fail = true;
    const q = createSaveQueue<string>({
      timers: t.timers,
      random: () => 1,
      retry: { attempts: 3, backoffMs: [100, 200] },
      save: async () => {
        calls++;
        if (fail) throw new Error("boom");
      },
    });
    q.push("x", 1);
    t.run();
    await tick();
    expect(t.delays.slice(-1)).toEqual([100]);
    t.run();
    await tick();
    expect(t.delays.slice(-1)).toEqual([200]);
    t.run();
    await tick();
    expect(q.status.getSnapshot()).toBe("error");
    expect(calls).toBe(3);
    expect(q.pending.getSnapshot()).toBe(1);
    fail = false;
    await q.flush();
    expect(q.status.getSnapshot()).toBe("saved");
    expect(q.pending.getSnapshot()).toBe(0);
  });

  it("EC-SAV-03 a conflict stops the queue until resolved", async () => {
    const t = manual();
    const conflicts: string[] = [];
    let calls = 0;
    const q = createSaveQueue<string>({
      timers: t.timers,
      save: async () => {
        calls++;
        return calls === 1 ? { conflict: "remote-doc" } : undefined;
      },
      onConflict: (r) => conflicts.push(r),
    });
    q.push("mine", 1);
    t.run();
    await tick();
    expect(q.status.getSnapshot()).toBe("conflict");
    expect(conflicts).toEqual(["remote-doc"]);
    q.push("mine2", 2);
    t.run();
    await tick();
    expect(calls).toBe(1); // nothing is sent while conflicted
    q.resolveConflict();
    q.push("adopted", 3);
    t.run();
    await tick();
    expect(calls).toBe(2);
    expect(q.status.getSnapshot()).toBe("saved");
  });

  it("EC-SAV-04 offline pauses the queue and resumes when back online", async () => {
    const t = manual();
    let online = false;
    const listeners = new Set<() => void>();
    const saved: number[] = [];
    const q = createSaveQueue<string>({
      timers: t.timers,
      online: {
        isOnline: () => online,
        subscribe: (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
      },
      save: async (_v, { version }) => void saved.push(version),
    });
    q.push("x", 1);
    t.run();
    await tick();
    expect(q.status.getSnapshot()).toBe("offline");
    expect(saved).toEqual([]);
    online = true;
    for (const l of listeners) l();
    await tick();
    expect(saved).toEqual([1]);
    expect(q.status.getSnapshot()).toBe("saved");
  });

  it("EC-SAV-05 page hide hands the pending value to the beacon", async () => {
    const t = manual();
    const sent: string[] = [];
    const q = createSaveQueue<string>({
      timers: t.timers,
      save: () => new Promise<void>(() => undefined),
      beacon: (v) => {
        sent.push(v);
        return true;
      },
    });
    q.push("last words", 7);
    q.pageHide();
    expect(sent).toEqual(["last words"]);
    expect(q.pending.getSnapshot()).toBe(0);
    expect(q.savedVersion()).toBe(7);
  });

  it("destroy aborts the in-flight request", async () => {
    const t = manual();
    let aborted = false;
    const q = createSaveQueue<string>({
      timers: t.timers,
      save: (_v, { signal }) =>
        new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("aborted"));
          });
        }),
    });
    q.push("x", 1);
    t.run();
    await tick();
    q.destroy();
    expect(aborted).toBe(true);
    void vi;
  });
});
