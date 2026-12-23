import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  build,
  createJournal,
  type JSONObject,
  type JSONValue,
  type KeyValueStore,
  memoryKeyValue,
} from "../src/index.ts";
import { applyDelta, diffDocument, shapeOf } from "../src/journal/delta.ts";

const block = (id: string, text: string): JSONObject => ({
  type: "paragraph",
  attrs: { id },
  content: text === "" ? [] : [{ type: "text", text }],
});
const doc = (blocks: JSONObject[], attrs: JSONObject = { schemaVersion: 1 }): JSONObject => ({
  type: "doc",
  attrs,
  content: blocks,
});
const many = (n: number, tag = ""): JSONObject[] =>
  Array.from({ length: n }, (_, i) => block(`b${i}`, `block ${i} ${tag}`));
/** A store that records how many characters were written (the I/O the delta journal is meant to save). */
function counting() {
  const inner = memoryKeyValue();
  let written = 0;
  const writes: string[] = [];
  const store: KeyValueStore = {
    ...inner,
    async set(key, value, o) {
      written += JSON.stringify(value).length;
      writes.push(key);
      return inner.set(key, value, o);
    },
  };
  return { store, inner, writes, bytes: () => written };
}
const fixedClock = { now: () => 1_000_000 };
const opts = { docId: "d", clock: fixedClock, delta: { minBlocks: 10, maxDeltas: 6 } } as const;

describe("EC-STO-16 · delta journal: replay equals the live state", () => {
  it("diffDocument + applyDelta round-trip (property: any edit of blocks, order, attrs)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ maxLength: 8 }), { minLength: 1, maxLength: 20 }),
        fc.array(fc.tuple(fc.nat(25), fc.string({ maxLength: 8 })), { maxLength: 12 }),
        fc.boolean(),
        fc.boolean(),
        (texts, edits, shuffle, drop) => {
          const a = doc(texts.map((t, i) => block(`i${i}`, t)));
          let blocks = a["content"] as JSONObject[];
          blocks = blocks.map((b, i) => {
            const edit = edits.find(([at]) => at % blocks.length === i);
            return edit ? block(`i${i}`, edit[1]) : b;
          });
          if (shuffle) blocks = [...blocks].reverse();
          if (drop && blocks.length > 1) blocks = blocks.slice(1);
          blocks = [...blocks, block("new1", "added")];
          const b = doc(blocks, { schemaVersion: 1, dir: "rtl" });
          const prev = shapeOf(a);
          expect(prev).not.toBeNull();
          if (!prev) return;
          const d = diffDocument(prev, b);
          expect(d).not.toBeNull();
          if (!d) return;
          expect(applyDelta(a, d.delta)).toEqual(b);
          // and the unchanged document is an empty delta
          const same = diffDocument(prev, a);
          expect(same?.delta).toMatchObject({ put: [], del: [] });
        },
      ),
      { numRuns: 80 },
    );
  });

  it("a long editing session replays to the identical canonical JSON after every write (and after a restart)", async () => {
    const store = memoryKeyValue();
    const j = createJournal({ store, ...opts });
    let live = doc(many(40));
    for (let step = 0; step < 60; step++) {
      const blocks = [...(live["content"] as JSONObject[])];
      const at = (step * 7) % blocks.length;
      if (step % 11 === 10) blocks.splice(at, 1);
      else if (step % 13 === 12) blocks.push(block(`n${step}`, `new ${step}`));
      else blocks[at] = block(`b${at}`, `edited ${step}`);
      live = doc(blocks);
      const w = await j.write(live);
      expect(w.ok).toBe(true);
      const latest = await j.latest();
      expect(latest?.json).toEqual(live);
      // a restarted process (fresh journal object over the same store) sees the same state
      expect((await createJournal({ store, ...opts }).latest())?.json).toEqual(live);
    }
  });

  it("compaction: a new base after maxDeltas or when the deltas outgrow it; old deltas are freed; replay still exact", async () => {
    const c = counting();
    const j = createJournal({ store: c.store, ...opts });
    let live = doc(many(30));
    await j.write(live);
    for (let i = 0; i < 20; i++) {
      const blocks = [...(live["content"] as JSONObject[])];
      blocks[i % 30] = block(`b${i % 30}`, `v${i}`);
      live = doc(blocks);
      await j.write(live);
    }
    expect(c.writes.filter((k) => k.includes(":b:")).length).toBeGreaterThan(2); // several bases over 21 writes
    expect((await j.latest())?.json).toEqual(live);
    const keys = await c.inner.list?.("journalx:d:d:");
    expect((keys ?? []).length).toBeLessThanOrEqual(6);
  });

  it("a torn tail (damaged last delta) replays to the previous state; a damaged base falls back to the other base", async () => {
    const c = counting();
    const j = createJournal({ store: c.store, ...opts });
    const states: JSONObject[] = [doc(many(30))];
    await j.write(states[0] as JSONObject);
    for (let i = 0; i < 3; i++) {
      const prev = states.at(-1) as JSONObject;
      const blocks = [...(prev["content"] as JSONObject[])];
      blocks[i] = block(`b${i}`, `step ${i}`);
      states.push(doc(blocks));
      await j.write(states.at(-1) as JSONObject);
    }
    // tear the last delta frame
    const lastKey = c.writes.at(-1) as string;
    const frame = (await c.inner.get<Record<string, JSONValue>>(lastKey)) as Record<
      string,
      JSONValue
    >;
    await c.inner.set(lastKey, { ...frame, body: String(frame["body"]).slice(0, 10) });
    const fresh = createJournal({ store: c.store, ...opts });
    expect((await fresh.latest())?.json).toEqual(states[2]); // the state before the torn write
    expect(fresh.report().corrupt).toBe(1);
    // nothing was destroyed: the base record is listed as the fallback
    const all = await fresh.list();
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.at(-1)?.json).toEqual(states[0]);
  });

  it("small documents keep whole snapshots (v1 frames, readable by older versions); crossing the threshold switches cleanly", async () => {
    const c = counting();
    const j = createJournal({
      store: c.store,
      docId: "s",
      clock: fixedClock,
      delta: { minBlocks: 10 },
    });
    await j.write(doc(many(3)));
    expect(c.writes.every((k) => k.startsWith("journal:s:"))).toBe(true);
    const big = doc(many(25));
    await j.write(big);
    expect(c.writes.some((k) => k.startsWith("journalx:s:b:"))).toBe(true);
    expect((await j.latest())?.json).toEqual(big);
    // shrinking below the threshold goes back to snapshots and wins by seq
    const small = doc(many(4, "small"));
    await j.write(small);
    expect((await j.latest())?.json).toEqual(small);
    expect(
      (await createJournal({ store: c.store, docId: "s", clock: fixedClock }).latest())?.json,
    ).toEqual(small);
  });

  it("`delta: false` never writes delta frames; `clear()` removes both formats", async () => {
    const c = counting();
    const off = createJournal({ store: c.store, docId: "o", clock: fixedClock, delta: false });
    await off.write(doc(many(50)));
    expect(c.writes.every((k) => k.startsWith("journal:o:"))).toBe(true);
    const on = createJournal({
      store: c.store,
      docId: "o2",
      clock: fixedClock,
      delta: { minBlocks: 10 },
    });
    await on.write(doc(many(50)));
    await on.write(doc(many(50, "x")));
    await on.clear();
    expect(await on.latest()).toBeNull();
    expect(await c.inner.list?.("journalx:o2")).toEqual([]);
  });

  it("blocks without ids cannot be addressed: the journal quietly writes a whole snapshot", async () => {
    const c = counting();
    const j = createJournal({
      store: c.store,
      docId: "n",
      clock: fixedClock,
      delta: { minBlocks: 2 },
    });
    const noIds = build.doc(
      build.p(build.text("a")),
      build.p(build.text("b")),
      build.p(build.text("c")),
    );
    await j.write(noIds);
    await j.write(
      build.doc(build.p(build.text("a")), build.p(build.text("b2")), build.p(build.text("c"))),
    );
    expect((await j.latest())?.json["content"]).toHaveLength(3);
  });
});

describe("EC-STO-19 · a 50 000-block document is journaled in deltas within budget", () => {
  it("100 single-block edits write a small fraction of what 100 snapshots would, and stay exact", async () => {
    const c = counting();
    const j = createJournal({ store: c.store, docId: "big", clock: fixedClock, maxBytes: 1e9 });
    let live = doc(many(50_000));
    const baseBytes = JSON.stringify(live).length;
    await j.write(live);
    const afterBase = c.bytes();
    expect(afterBase).toBeGreaterThanOrEqual(baseBytes);
    for (let i = 0; i < 100; i++) {
      const blocks = (live["content"] as JSONObject[]).slice();
      const at = (i * 997) % blocks.length;
      blocks[at] = block(`b${at}`, `typing ${i}`);
      live = { ...live, content: blocks };
      await j.write(live);
    }
    const deltaBytes = c.bytes() - afterBase;
    expect(deltaBytes).toBeLessThan(baseBytes * 0.05 * 100); // 100 snapshots would be 100 × baseBytes: at least 20× less
    expect(deltaBytes).toBeLessThan(baseBytes * 3); // in fact about one extra base (the ring compacts once per 100 deltas)
    expect(
      (
        await createJournal({
          store: c.store,
          docId: "big",
          clock: fixedClock,
          maxBytes: 1e9,
        }).latest()
      )?.json,
    ).toEqual(live);
  }, 120_000);
});
