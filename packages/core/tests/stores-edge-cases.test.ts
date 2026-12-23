import { describe, expect, it } from "vitest";
import type { DocumentStore, KeyValueStore } from "../src/stores/index.ts";
import {
  composeDocumentStores,
  createScratchStore,
  createStoreRegistry,
  encrypted,
  memoryDocumentStore,
  memoryKeyValue,
  namespaced,
} from "../src/stores/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

/** A key-value store that records every write so "nothing was persisted" can be asserted. */
function spyStore(): { store: KeyValueStore; writes: string[] } {
  const inner = memoryKeyValue();
  const writes: string[] = [];
  return {
    writes,
    store: {
      ...inner,
      async set(key, value, options) {
        writes.push(key);
        await inner.set(key, value, options);
      },
    },
  };
}

describe("EC-STO-03 · CAS save conflict (two tabs/devices)", () => {
  it("returns the remote document as the conflict and never overwrites it", async () => {
    const store = memoryDocumentStore();
    const first = await store.save("d", doc("base"), { baseVersion: null, saveId: "a" });
    expect(first.ok).toBe(true);
    // Tab B saves on top of the base; tab A (still on the base) then loses the race.
    const b = await store.save("d", doc("theirs"), {
      baseVersion: first.ok ? first.version : null,
      saveId: "b",
    });
    expect(b.ok).toBe(true);
    const a = await store.save("d", doc("mine"), {
      baseVersion: first.ok ? first.version : null,
      saveId: "c",
    });
    expect(a.ok).toBe(false);
    if (!a.ok && "conflict" in a) {
      expect(a.conflict.json).toEqual(doc("theirs"));
    } else {
      throw new Error("expected a conflict result");
    }
    expect((await store.load("d"))?.json).toEqual(doc("theirs"));
  });
});

describe("EC-STO-04 · retried save with the same idempotency key", () => {
  it("is applied exactly once and returns the same result", async () => {
    const store = memoryDocumentStore();
    let notifications = 0;
    store.subscribe?.("d", () => {
      notifications += 1;
    });
    const one = await store.save("d", doc("x"), { baseVersion: null, saveId: "same" });
    const two = await store.save("d", doc("x"), { baseVersion: null, saveId: "same" });
    expect(two).toEqual(one);
    expect(notifications).toBe(1);
    expect((await store.versions?.list("d"))?.length).toBe(1);
  });
});

describe("EC-STO-09 · logout / user switch on a shared device", () => {
  it("clearing one user's namespace leaves the other user's data alone", async () => {
    const shared = memoryKeyValue();
    const alice = namespaced(shared, "app:alice:");
    const bob = namespaced(shared, "app:bob:");
    await alice.set("draft", { text: "alice secret" });
    await bob.set("draft", { text: "bob note" });
    expect(await bob.get("draft")).toEqual({ text: "bob note" });
    await alice.clear?.();
    expect(await alice.get("draft")).toBeNull();
    expect(await bob.get("draft")).toEqual({ text: "bob note" });
    // The next user on the device cannot read the previous user's keys through their own namespace.
    const carol = namespaced(shared, "app:carol:");
    expect(await carol.get("draft")).toBeNull();
    expect(await carol.list?.("")).toEqual([]);
  });
});

describe("EC-STO-10 · ephemeral editors", () => {
  it("never write to a persistent store, even when one is configured", async () => {
    const persistent = spyStore();
    const registry = createStoreRegistry(
      { drafts: persistent.store, journal: persistent.store, prefs: persistent.store },
      true,
    );
    await registry.get("drafts").set("k", { v: 1 });
    await registry.get("journal").set("k", { v: 2 });
    await registry.get("prefs").set("k", { v: 3 });
    expect(persistent.writes).toEqual([]);
    expect(await registry.get("drafts").get("k")).toEqual({ v: 1 });
  });
});

describe("EC-STO-15 · composed stores: read-through / write-behind", () => {
  const failing: DocumentStore = {
    async load() {
      return null;
    },
    async save() {
      throw new Error("write target down");
    },
  };

  it("surfaces a failing write target and never fills the cache ahead of it", async () => {
    const cache = memoryDocumentStore();
    const composed = composeDocumentStores({ read: [], write: failing, cache });
    await expect(composed.save("d", doc("x"), { baseVersion: null, saveId: "1" })).rejects.toThrow(
      "write target down",
    );
    expect(await cache.load("d")).toBeNull();
  });

  it("a failing cache never fails a durable save", async () => {
    const write = memoryDocumentStore();
    const brokenCache: DocumentStore = {
      async load() {
        return null;
      },
      async save() {
        throw new Error("cache down");
      },
    };
    const composed = composeDocumentStores({ read: [], write, cache: brokenCache });
    const result = await composed.save("d", doc("x"), { baseVersion: null, saveId: "1" });
    expect(result.ok).toBe(true);
    expect((await write.load("d"))?.json).toEqual(doc("x"));
  });
});

describe("EC-STO-18 · encrypted store with an unavailable key", () => {
  it("reads as locked (null) and never falls back to writing plaintext", async () => {
    const inner = spyStore();
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    let available = true;
    const store = encrypted(inner.store, async () => {
      if (!available) throw new Error("key locked");
      return key;
    });
    await store.set("secret", { text: "classified" });
    expect(await store.get("secret")).toEqual({ text: "classified" });

    available = false; // key rotated away / vault locked
    expect(await store.get("secret")).toBeNull();
    inner.writes.length = 0;
    await expect(store.set("other", { text: "plain?" })).rejects.toThrow("key locked");
    expect(inner.writes).toEqual([]);
    expect(await inner.store.get("other")).toBeNull();
  });
});

describe("EC-STO-22 · concurrent writers to the same key", () => {
  it("is last-writer-wins and every subscriber sees every write in order", async () => {
    const store = memoryKeyValue();
    const seen: unknown[] = [];
    store.subscribe?.("k", (v) => seen.push(v));
    await Promise.all([
      store.set("k", { w: 1 }),
      store.set("k", { w: 2 }),
      store.set("k", { w: 3 }),
    ]);
    expect(await store.get("k")).toEqual({ w: 3 });
    expect(seen).toEqual([{ w: 1 }, { w: 2 }, { w: 3 }]);
  });
});

describe("EC-STO-25 · scratch stores release everything", () => {
  it("clear() drops all values and a consumed value cannot be read twice", () => {
    const scratch = createScratchStore();
    scratch.put("a", { v: 1 });
    scratch.put("b", { v: 2 });
    expect(scratch.take("a")).toEqual({ v: 1 });
    expect(scratch.take("a")).toBeNull();
    scratch.clear();
    expect(scratch.size).toBe(0);
    expect(scratch.peek("b")).toBeNull();
  });
});
