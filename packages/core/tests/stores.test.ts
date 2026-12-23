import { documentStoreContract, keyValueStoreContract } from "@muharrir/testing";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { StorageLike } from "../src/stores/index.ts";
import {
  composeDocumentStores,
  createScratchStore,
  createSliceStore,
  createStoreRegistry,
  encrypted,
  indexedDbKeyValue,
  memoryDocumentStore,
  memoryKeyValue,
  namespaced,
  webStorageKeyValue,
} from "../src/stores/index.ts";

class FakeStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  private readonly quota: number;
  constructor(quota = Number.POSITIVE_INFINITY) {
    this.quota = quota;
  }
  get length(): number {
    return this.map.size;
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if ([...this.map.values()].reduce((n, s) => n + s.length, 0) + v.length > this.quota)
      throw new Error("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
}

keyValueStoreContract("memory", (clock) => memoryKeyValue(clock));
keyValueStoreContract("webStorage", (clock) => webStorageKeyValue(new FakeStorage(), { clock }));
keyValueStoreContract("indexedDb (fake)", (clock) =>
  indexedDbKeyValue({
    name: `t${Math.random()}`,
    factory: new IDBFactory(),
    keyRange: IDBKeyRange,
    clock,
    channel: null,
  }),
);
keyValueStoreContract("namespaced(memory)", (clock) =>
  namespaced(memoryKeyValue(clock), "app:u1:"),
);
documentStoreContract("memory", () => memoryDocumentStore());

describe("stores: edge cases", () => {
  it("EC-STO: web storage degrades to memory when the quota is exceeded and reports unsafe", async () => {
    let unsafe: unknown = null;
    const kv = webStorageKeyValue(new FakeStorage(50), { onUnsafe: (e) => (unsafe = e) });
    await kv.set("big", "x".repeat(500));
    expect(await kv.get("big")).toBe("x".repeat(500));
    expect(kv.unsafe).toBe(true);
    expect(String(unsafe)).toMatch(/Quota/);
  });

  it("EC-STO: web storage tolerates a throwing/blocked storage (private window)", async () => {
    const blocked: StorageLike = {
      length: 0,
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("SecurityError");
      },
      removeItem() {
        throw new Error("SecurityError");
      },
      key() {
        throw new Error("SecurityError");
      },
    };
    const kv = webStorageKeyValue(blocked);
    await kv.set("k", { a: 1 });
    expect(await kv.get("k")).toEqual({ a: 1 });
    expect(kv.unsafe).toBe(true);
  });

  it("namespaced stores isolate users and clear only their namespace", async () => {
    const inner = memoryKeyValue();
    const a = namespaced(inner, "u1:");
    const b = namespaced(inner, "u2:");
    await a.set("k", 1);
    await b.set("k", 2);
    expect(await a.get("k")).toBe(1);
    await a.clear?.("");
    expect(await a.get("k")).toBeNull();
    expect(await b.get("k")).toBe(2);
  });

  it("encrypted store round-trips, hides plaintext and rejects the wrong key", async () => {
    const inner = memoryKeyValue();
    const mk = () =>
      globalThis.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
        "encrypt",
        "decrypt",
      ]);
    const key1 = await mk();
    const key2 = await mk();
    const enc = encrypted(inner, async () => key1);
    await enc.set("secret", { msg: "مرحبا" });
    expect(JSON.stringify(await inner.get("secret"))).not.toContain("مرحبا");
    expect(await enc.get("secret")).toEqual({ msg: "مرحبا" });
    expect(await encrypted(inner, async () => key2).get("secret")).toBeNull();
  });

  it("composeDocumentStores reads through the cache and writes to the authoritative store", async () => {
    const remote = memoryDocumentStore();
    const cache = memoryDocumentStore();
    const store = composeDocumentStores({ read: [remote], write: remote, cache });
    const json = { type: "doc", content: [{ type: "paragraph" }] };
    const r = await store.save("d", json, { baseVersion: null, saveId: "1" });
    expect(r.ok).toBe(true);
    expect((await cache.load("d"))?.json).toEqual(json);
    expect((await store.load("d"))?.json).toEqual(json);
  });

  it("registry: ephemeral forces memory; `false` disables a purpose's backend", async () => {
    const durable = memoryKeyValue();
    const reg = createStoreRegistry({ prefs: durable, drafts: false });
    await reg.get("prefs").set("a", 1);
    expect(await durable.get("a")).toBe(1);
    await reg.get("drafts").set("a", 1);
    expect(await durable.get("a")).toBe(1);
    const eph = createStoreRegistry({ prefs: durable }, true);
    await eph.get("prefs").set("b", 2);
    expect(await durable.get("b")).toBeNull();
  });

  it("scratch store is consume-once", () => {
    const s = createScratchStore();
    s.put("k", { a: 1 });
    expect(s.peek("k")).toEqual({ a: 1 });
    expect(s.take("k")).toEqual({ a: 1 });
    expect(s.take("k")).toBeNull();
  });

  it("slices: synchronous updates, subscriptions, persistence and hydration", async () => {
    const kv = memoryKeyValue();
    const store = createSliceStore();
    const open = store.slice<boolean>({
      key: "toggle:open",
      initial: false,
      persist: { store: kv },
    });
    const seen: boolean[] = [];
    open.subscribe((v) => seen.push(v));
    open.set(true);
    open.set((p) => !p);
    open.set(false);
    expect(seen).toEqual([true, false]);
    await new Promise((r) => setTimeout(r, 5));
    expect(await kv.get("toggle:open")).toBe(false);
    await kv.set("toggle:open", true);
    const store2 = createSliceStore();
    const again = store2.slice<boolean>({
      key: "toggle:open",
      initial: false,
      persist: { store: kv },
    });
    await again.hydrate();
    expect(again.get()).toBe(true);
  });
});
