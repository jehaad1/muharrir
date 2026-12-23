import type { DocumentStore, KeyValueStore } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { blocksDoc, docOf, para, text } from "./fixtures.ts";

/** A controllable clock for TTL tests. */
export interface FakeClock {
  now(): number;
  advance(ms: number): void;
}
/** Create a fake clock starting at `start`. */
export function fakeClock(start = 1_700_000_000_000): FakeClock {
  let t = start;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
  };
}

/** Contract every `KeyValueStore` implementation must satisfy. `make(clock)` must honor the clock for TTLs. */
export function keyValueStoreContract(
  name: string,
  make: (clock: FakeClock) => KeyValueStore | Promise<KeyValueStore>,
): void {
  describe(`KeyValueStore contract: ${name}`, () => {
    it("returns null for missing keys and round-trips nested JSON incl. Arabic", async () => {
      const kv = await make(fakeClock());
      expect(await kv.get("nope")).toBeNull();
      const value = { a: [1, 2, { b: null }], t: "مرحبا 👋", n: 1.5, ok: true };
      await kv.set("k1", value);
      expect(await kv.get("k1")).toEqual(value);
    });

    it("overwrites and deletes", async () => {
      const kv = await make(fakeClock());
      await kv.set("k", 1);
      await kv.set("k", 2);
      expect(await kv.get("k")).toBe(2);
      await kv.delete("k");
      expect(await kv.get("k")).toBeNull();
      await kv.delete("never-existed");
    });

    it("lists by prefix (sorted) and clears by prefix", async () => {
      const kv = await make(fakeClock());
      if (!kv.list || !kv.clear) return;
      for (const k of ["a:2", "a:1", "b:1"]) await kv.set(k, k);
      expect(await kv.list("a:")).toEqual(["a:1", "a:2"]);
      await kv.clear("a:");
      expect(await kv.list("")).toEqual(["b:1"]);
      await kv.clear();
      expect(await kv.list("")).toEqual([]);
    });

    it("expires entries after their TTL", async () => {
      const clock = fakeClock();
      const kv = await make(clock);
      await kv.set("t", "v", { ttlMs: 1000 });
      expect(await kv.get("t")).toBe("v");
      clock.advance(999);
      expect(await kv.get("t")).toBe("v");
      clock.advance(2);
      expect(await kv.get("t")).toBeNull();
    });

    it("handles a 1 MB value and concurrent writes (last write wins, no corruption)", async () => {
      const kv = await make(fakeClock());
      const big = "x".repeat(1_000_000);
      await kv.set("big", big);
      expect(((await kv.get<string>("big")) ?? "").length).toBe(1_000_000);
      await Promise.all(Array.from({ length: 20 }, (_, i) => kv.set("race", i)));
      const final = await kv.get<number>("race");
      expect(typeof final).toBe("number");
    });

    it("notifies subscribers on set and delete", async () => {
      const kv = await make(fakeClock());
      if (!kv.subscribe) return;
      const seen: unknown[] = [];
      const off = kv.subscribe("s", (v) => seen.push(v));
      await kv.set("s", { n: 1 });
      await kv.delete("s");
      await new Promise((r) => setTimeout(r, 10));
      off();
      await kv.set("s", { n: 2 });
      await new Promise((r) => setTimeout(r, 10));
      expect(seen).toEqual([{ n: 1 }, null]);
    });
  });
}

/**
 * Contract every `DocumentStore` implementation must satisfy.
 * @example
 * ```tsx
 * import { memoryDocumentStore } from "@muharrir/core";
 * import { documentStoreContract } from "@muharrir/testing";
 *
 * documentStoreContract("my store", () => memoryDocumentStore());
 * ```
 */
export function documentStoreContract(
  name: string,
  make: () => DocumentStore | Promise<DocumentStore>,
): void {
  describe(`DocumentStore contract: ${name}`, () => {
    const doc1 = docOf(para(text("one")));
    const doc2 = docOf(para(text("two")));

    it("loads null for a missing document; creates with baseVersion=null", async () => {
      const s = await make();
      expect(await s.load("d1")).toBeNull();
      const r = await s.save("d1", doc1, { baseVersion: null, saveId: "s1" });
      expect(r.ok).toBe(true);
      const loaded = await s.load("d1");
      expect(loaded?.json).toEqual(doc1);
      expect(typeof loaded?.version).toBe("string");
    });

    it("rejects stale saves with the current document (compare-and-set)", async () => {
      const s = await make();
      const first = await s.save("d", doc1, { baseVersion: null, saveId: "a" });
      if (!first.ok) throw new Error("setup failed");
      const second = await s.save("d", doc2, { baseVersion: first.version, saveId: "b" });
      expect(second.ok).toBe(true);
      const stale = await s.save("d", doc1, { baseVersion: first.version, saveId: "c" });
      expect(stale.ok).toBe(false);
      if (!stale.ok && "conflict" in stale) expect(stale.conflict.json).toEqual(doc2);
      else throw new Error("expected a conflict");
    });

    it("is idempotent for a repeated saveId (retries never double-apply)", async () => {
      const s = await make();
      const a = await s.save("d", doc1, { baseVersion: null, saveId: "same" });
      const b = await s.save("d", doc1, { baseVersion: null, saveId: "same" });
      expect(a).toEqual(b);
    });

    it("same content yields the same hash regardless of key order", async () => {
      const s = await make();
      const a = await s.save(
        "h1",
        { type: "doc", content: [] },
        { baseVersion: null, saveId: "1" },
      );
      const b = await s.save(
        "h2",
        { content: [], type: "doc" },
        { baseVersion: null, saveId: "2" },
      );
      if (!a.ok || !b.ok) throw new Error("save failed");
      expect(a.hash).toBe(b.hash);
    });

    it("lists with prefix and deletes", async () => {
      const s = await make();
      if (!s.list || !s.delete) return;
      await s.save("p/1", doc1, { baseVersion: null, saveId: "1" });
      await s.save("p/2", doc1, { baseVersion: null, saveId: "2" });
      await s.save("q/1", doc1, { baseVersion: null, saveId: "3" });
      expect((await s.list({ prefix: "p/" })).items.map((i) => i.id)).toEqual(["p/1", "p/2"]);
      await s.delete("p/1");
      expect(await s.load("p/1")).toBeNull();
    });

    it("pushes remote saves to subscribers", async () => {
      const s = await make();
      if (!s.subscribe) return;
      const seen: string[] = [];
      const off = s.subscribe("sub", (d) => seen.push(d.version));
      await s.save("sub", doc1, { baseVersion: null, saveId: "1" });
      off();
      await s.save("sub", doc2, { baseVersion: "v1", saveId: "2" });
      expect(seen).toHaveLength(1);
    });

    it("saves and loads a 50k-block document intact", async () => {
      const s = await make();
      const big = blocksDoc(50_000);
      const r = await s.save("big", big, { baseVersion: null, saveId: "big" });
      expect(r.ok).toBe(true);
      const back = await s.load("big");
      expect(((back?.json["content"] ?? []) as unknown[]).length).toBe(50_000);
    }, 30_000);
  });
}
