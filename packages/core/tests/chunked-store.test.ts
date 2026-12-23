import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  build,
  chunkedDocumentStore,
  type DocumentStore,
  hashJSON,
  type JSONObject,
  memoryDocumentStore,
  verifiedDocumentStore,
} from "../src/index.ts";

const para = (text: string): JSONObject => build.p(build.text(text));
const docOf = (texts: string[]): JSONObject => build.doc(...texts.map(para));
const big = (n: number): JSONObject =>
  docOf(Array.from({ length: n }, (_, i) => `block ${i} ${"x".repeat(60)}`));
/** Replace NUL and lone surrogates (the schema refuses them, so they never reach a document). */
const wellFormed = (text: string): string =>
  Array.from(text, (ch) => {
    const c = ch.codePointAt(0) ?? 0;
    return c === 0 || (c >= 0xd800 && c <= 0xdfff) ? "x" : ch;
  }).join("");
const opts = { baseVersion: null, saveId: "s1" } as const;

/** A backend that refuses records above `limit` characters, like a database with a document size limit. */
function limited(limit: number) {
  const inner = memoryDocumentStore();
  const sizes: number[] = [];
  const store: DocumentStore = {
    ...inner,
    async save(id, json, o) {
      const size = JSON.stringify(json).length;
      sizes.push(size);
      if (size > limit) throw new Error(`document too large (${size} > ${limit})`);
      return inner.save(id, json, o);
    },
  };
  return { inner, store, sizes };
}

describe("EC-STO-24 · documents above the backend's record limit are chunked", () => {
  it("a small document is stored unchanged (no pointer, no extra records)", async () => {
    const inner = memoryDocumentStore();
    const store = chunkedDocumentStore(inner, { maxChunkChars: 5000 });
    const doc = docOf(["small"]);
    const saved = await store.save("d", doc, opts);
    expect(saved).toMatchObject({ ok: true, hash: hashJSON(doc) });
    expect((await inner.load("d"))?.json).toEqual(doc);
    expect((await inner.list?.({ prefix: "" }))?.items.map((i) => i.id)).toEqual(["d"]);
  });

  it("a big document passes a size-limited backend, round-trips exactly and reports the real document hash", async () => {
    const { store, sizes } = limited(6000);
    const chunked = chunkedDocumentStore(store, { maxChunkChars: 5000 });
    const doc = big(300); // ≈ 40 KB
    const saved = await chunked.save("d", doc, opts);
    expect(saved).toMatchObject({ ok: true, hash: hashJSON(doc) });
    expect(Math.max(...sizes)).toBeLessThanOrEqual(6000);
    const loaded = await chunked.load("d");
    expect(loaded?.json).toEqual(doc);
    expect(loaded?.version).toBe("v1");
    expect(await chunked.load("missing")).toBeNull();
  });

  it("property: any document and chunk size reassemble to the identical JSON (unicode, surrogate pairs, empty text)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.string({ unit: "binary", maxLength: 80 }), { minLength: 1, maxLength: 60 }),
        fc.integer({ min: 1000, max: 4000 }),
        async (texts, size) => {
          const clean = texts.map(wellFormed);
          const store = chunkedDocumentStore(memoryDocumentStore(), { maxChunkChars: size });
          const doc = docOf(clean.concat(Array(40).fill("filler 🧑‍🧑‍🧒‍🧒 ".repeat(8))));
          const saved = await store.save("p", doc, { baseVersion: null, saveId: "a" });
          expect(saved.ok).toBe(true);
          expect((await store.load("p"))?.json).toEqual(doc);
        },
      ),
      { numRuns: 25 },
    );
  });

  it("the next version replaces the pointer and garbage-collects the previous chunks; a small save after a big one works", async () => {
    const inner = memoryDocumentStore();
    const store = chunkedDocumentStore(inner, { maxChunkChars: 3000 });
    const first = await store.save("d", big(100), { baseVersion: null, saveId: "a" });
    expect(first.ok).toBe(true);
    const ids = async () => (await inner.list?.({ prefix: "" }))?.items.map((i) => i.id) ?? [];
    expect((await ids()).filter((i) => i.includes("#chunk:a:")).length).toBeGreaterThan(1);
    const second = await store.save("d", big(120), { baseVersion: "v1", saveId: "b" });
    expect(second).toMatchObject({ ok: true, version: "v2" });
    expect((await ids()).filter((i) => i.includes("#chunk:a:"))).toEqual([]);
    const third = await store.save("d", docOf(["tiny"]), { baseVersion: "v2", saveId: "c" });
    expect(third.ok).toBe(true);
    expect((await store.load("d"))?.json).toEqual(docOf(["tiny"]));
  });

  it("a retried save (same saveId, e.g. a network flap) is idempotent; a stale base is a conflict with the reassembled remote", async () => {
    const inner = memoryDocumentStore();
    const store = chunkedDocumentStore(inner, { maxChunkChars: 3000 });
    const doc = big(80);
    const a = await store.save("d", doc, { baseVersion: null, saveId: "same" });
    const b = await store.save("d", doc, { baseVersion: null, saveId: "same" });
    expect(a.ok && b.ok && a.version === b.version).toBe(true);
    const theirs = await store.save("d", big(90), { baseVersion: "v1", saveId: "t" });
    expect(theirs.ok).toBe(true);
    const mine = await store.save("d", big(95), { baseVersion: "v1", saveId: "m" });
    expect(mine.ok).toBe(false);
    expect(!mine.ok && "conflict" in mine && mine.conflict.json).toEqual(big(90));
    const ids = (await inner.list?.({ prefix: "" }))?.items.map((i) => i.id) ?? [];
    expect(ids.some((i) => i.includes("#chunk:m:"))).toBe(false); // the losing save left no orphans
  });

  it("a missing or altered chunk is an `E_SAVE_MISMATCH` on load, never a silently truncated document", async () => {
    const inner = memoryDocumentStore();
    const store = chunkedDocumentStore(inner, { maxChunkChars: 3000 });
    await store.save("d", big(100), { baseVersion: null, saveId: "a" });
    const chunk = (await inner.list?.({ prefix: "d#chunk:a:1" }))?.items[0];
    expect(chunk).toBeTruthy();
    const original = await inner.load(chunk?.id ?? "");
    await inner.save(
      chunk?.id ?? "",
      { type: "muharrir-chunk", index: 1, data: "tampered" },
      {
        baseVersion: original?.version ?? null,
        saveId: "evil",
      },
    );
    await expect(store.load("d")).rejects.toMatchObject({ code: "E_SAVE_MISMATCH" });
    await inner.delete?.(chunk?.id ?? "");
    await expect(store.load("d")).rejects.toMatchObject({ code: "E_SAVE_MISMATCH" });
  });

  it("subscribers receive the reassembled document; it composes with verifiedDocumentStore", async () => {
    const inner = memoryDocumentStore();
    const store = verifiedDocumentStore(chunkedDocumentStore(inner, { maxChunkChars: 3000 }), {
      paranoid: true,
    });
    const seen: JSONObject[] = [];
    const stop = store.subscribe?.("d", (doc) => seen.push(doc.json));
    const doc = big(90);
    expect((await store.save("d", doc, { baseVersion: null, saveId: "a" })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    stop?.();
    expect(seen.at(-1)).toEqual(doc);
  });
});
