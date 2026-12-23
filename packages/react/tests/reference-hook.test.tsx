import type { JSONObject, NestedDocument, NestedDocumentStore } from "@muharrir/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { titleOf, useReferenceDocument } from "../src/index.ts";

const doc = (text: string): JSONObject => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

function fakeStore(seed: Record<string, NestedDocument> = {}) {
  const docs = new Map(Object.entries(seed));
  const listeners = new Set<(v: NestedDocument | null) => void>();
  const calls: string[] = [];
  let fail = 0;
  const store: NestedDocumentStore = {
    async load(id) {
      calls.push(`load:${id}`);
      return { ok: true, value: docs.get(id) ?? null };
    },
    async save(id, value) {
      calls.push(`save:${id}`);
      if (fail > 0) {
        fail -= 1;
        return { ok: false, error: new Error("offline") as never };
      }
      docs.set(id, value);
      for (const cb of [...listeners]) cb(value);
      return { ok: true, value: undefined };
    },
    subscribe(_id, cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return {
    store,
    docs,
    calls,
    failNext: () => {
      fail = 1;
    },
    external: (v: NestedDocument | null) => {
      for (const cb of [...listeners]) cb(v);
    },
  };
}

describe("EC-NST-33 · useReferenceDocument", () => {
  it("does nothing until enabled, then loads (once under StrictMode's double effect)", async () => {
    const f = fakeStore({ a: { doc: doc("hello"), title: "A" } });
    const { result, rerender } = renderHook(
      ({ on }) => useReferenceDocument(f.store, "a", on, "placeholder"),
      { initialProps: { on: false }, wrapper: StrictMode },
    );
    expect(result.current.state.status).toBe("idle");
    expect(f.calls).toEqual([]);
    rerender({ on: true });
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(result.current.state.title).toBe("A");
  });

  it("EC-NST-34 a missing document is `missing` (placeholder) or an empty ready editor (onMissing: empty); no store is missing too", async () => {
    const f = fakeStore();
    const a = renderHook(() => useReferenceDocument(f.store, "nope", true, "placeholder"));
    await waitFor(() => expect(a.result.current.state.status).toBe("missing"));
    const b = renderHook(() => useReferenceDocument(f.store, "nope", true, "empty"));
    await waitFor(() =>
      expect(b.result.current.state).toMatchObject({ status: "ready", doc: null }),
    );
    const c = renderHook(() => useReferenceDocument(undefined, "x", true, "placeholder"));
    await waitFor(() => expect(c.result.current.state.status).toBe("missing"));
  });

  it("saves are debounced into one write, flushed on demand and on unmount", async () => {
    const f = fakeStore({ a: { doc: doc("x") } });
    const { result, unmount } = renderHook(() =>
      useReferenceDocument(f.store, "a", true, "placeholder"),
    );
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    act(() => {
      result.current.save(doc("one"), "one");
      result.current.save(doc("two"), "two");
    });
    expect(f.calls.filter((c) => c.startsWith("save"))).toEqual([]);
    await act(() => result.current.flush());
    expect(f.calls.filter((c) => c.startsWith("save"))).toEqual(["save:a"]);
    expect(f.docs.get("a")).toEqual({ doc: doc("two"), title: "two" });
    act(() => result.current.save(doc("three"), "three"));
    unmount();
    await waitFor(() => expect(f.docs.get("a")?.title).toBe("three")); // unsaved text survives the island going away
  });

  it("EC-NST-35 a change from elsewhere reloads the child; the echo of our own save does not", async () => {
    const f = fakeStore({ a: { doc: doc("x") } });
    const { result } = renderHook(() => useReferenceDocument(f.store, "a", true, "placeholder"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    const rev = result.current.state.revision;
    act(() => result.current.save(doc("mine"), null));
    await act(() => result.current.flush()); // the store echoes our own document back
    expect(result.current.state.revision).toBe(rev);
    act(() => f.external({ doc: doc("theirs"), title: "T" }));
    expect(result.current.state).toMatchObject({ revision: rev + 1, title: "T" });
    act(() => f.external(null)); // deleted elsewhere
    expect(result.current.state.status).toBe("missing");
  });

  it("EC-NST-36 a failed save is reported, keeps the text queued and succeeds on the next flush", async () => {
    const f = fakeStore({ a: { doc: doc("x") } });
    const { result } = renderHook(() => useReferenceDocument(f.store, "a", true, "placeholder"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    f.failNext();
    act(() => result.current.save(doc("keep me"), "keep"));
    await act(() => result.current.flush());
    expect(result.current.saveFailed).toBe(true);
    expect(f.docs.get("a")?.title).toBeUndefined();
    await act(() => result.current.flush());
    expect(result.current.saveFailed).toBe(false);
    expect(f.docs.get("a")?.title).toBe("keep");
  });

  it("titleOf takes the first text, trimmed and capped; none for empty documents", () => {
    expect(titleOf(doc("  Hello world  "))).toBe("Hello world");
    expect(titleOf(doc("x".repeat(200)))?.length).toBe(80);
    expect(titleOf({ type: "doc", content: [{ type: "paragraph" }] })).toBeNull();
  });
});
