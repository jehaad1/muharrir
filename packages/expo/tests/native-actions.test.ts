import type { JSONValue } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import {
  keyValueFromActions,
  mentionDirectoryFromAction,
  uploaderFromActions,
} from "../src/index.ts";

describe("EC-EXP-04 · adapters derived from native actions", () => {
  it("the uploader signs through the action (the PUT stays in the webview)", async () => {
    const meta = {
      name: "a.png",
      size: 3,
      mime: "image/png",
      kind: "image",
      key: "a.png",
    } as const;
    const uploader = uploaderFromActions(async (m) => ({
      url: `https://put/${m.key}`,
      publicUrl: `https://cdn/${m.key}`,
    }));
    const signed = await uploader.sign(meta, {
      signal: new AbortController().signal,
      id: "u1" as never,
    });
    expect(signed).toEqual({ url: "https://put/a.png", publicUrl: "https://cdn/a.png" });
  });

  it("mention search drops answers for aborted queries", async () => {
    const dir = mentionDirectoryFromAction(async (q) => [{ id: q, label: q }]);
    const live = new AbortController();
    expect(await dir.search("ada", { signal: live.signal })).toEqual([{ id: "ada", label: "ada" }]);
    const stale = new AbortController();
    const pending = dir.search("gra", { signal: stale.signal });
    stale.abort();
    expect(await pending).toEqual([]);
  });
});

describe("EC-EXP-05 · native key-value actions as a KeyValueStore", () => {
  function fake() {
    const data = new Map<string, JSONValue>();
    let t = 1000;
    const store = keyValueFromActions(
      {
        get: async (k) => data.get(k) ?? null,
        set: async (k, v) => void data.set(k, v),
        delete: async (k) => void data.delete(k),
        list: async (prefix) => [...data.keys()].filter((k) => k.startsWith(prefix)),
      },
      () => t,
    );
    return { store, data, advance: (ms: number) => (t += ms) };
  }

  it("round-trips JSON, deletes and lists", async () => {
    const { store } = fake();
    await store.set("draft:1", { text: "hi", n: [1, 2] });
    expect(await store.get("draft:1")).toEqual({ text: "hi", n: [1, 2] });
    expect(await store.get("missing")).toBeNull();
    expect(await store.list?.("draft:")).toEqual(["draft:1"]);
    await store.delete("draft:1");
    expect(await store.get("draft:1")).toBeNull();
  });

  it("enforces the TTL on read and removes the expired entry", async () => {
    const { store, data, advance } = fake();
    await store.set("k", "v", { ttlMs: 50 });
    expect(await store.get("k")).toBe("v");
    advance(51);
    expect(await store.get("k")).toBeNull();
    expect(data.has("k")).toBe(false);
  });
});
