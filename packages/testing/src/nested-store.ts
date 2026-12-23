import {
  MuharrirError,
  type NestedDocument,
  type NestedDocumentStore,
  type NestedStoreOptions,
} from "@muharrir/core";
import { describe, expect, it } from "vitest";

const ok = <T>(value: T): { readonly ok: true; readonly value: T } => ({ ok: true, value });

/** An in-memory {@link NestedDocumentStore} with knobs for tests (latency, failures, call log). */
export interface MemoryNestedStore extends NestedDocumentStore {
  /** Stored documents by id (live view). */
  readonly docs: Map<string, NestedDocument>;
  /** Every call in order, e.g. `"load:a"`, `"save:a"`. */
  readonly calls: string[];
  /** Make the next `n` saves fail with `E_STORE`. */
  failSaves(n: number): void;
  /** Simulate another editor/tab changing a document (notifies subscribers, `null` deletes it). */
  setExternally(docId: string, value: NestedDocument | null): void;
  /** Delay every load by this many milliseconds (default 0). */
  latency: number;
}

/**
 * Create the reference store used by the contract tests and the playground demo.
 *
 * @example
 * const store = memoryNestedStore({ intro: { doc: build.doc(build.p(build.text("hi"))), title: "Intro" } });
 * @since 1.0.0
 */
export function memoryNestedStore(
  seed: Readonly<Record<string, NestedDocument>> = {},
): MemoryNestedStore {
  const docs = new Map(Object.entries(seed));
  const calls: string[] = [];
  const listeners = new Map<string, Set<(value: NestedDocument | null) => void>>();
  let failures = 0;
  const emit = (docId: string, value: NestedDocument | null): void => {
    for (const cb of [...(listeners.get(docId) ?? [])]) cb(value);
  };
  const store: MemoryNestedStore = {
    docs,
    calls,
    latency: 0,
    failSaves(n) {
      failures = n;
    },
    setExternally(docId, value) {
      if (value) docs.set(docId, value);
      else docs.delete(docId);
      emit(docId, value);
    },
    async load(docId, options?: NestedStoreOptions) {
      calls.push(`load:${docId}`);
      if (store.latency > 0) await new Promise((r) => setTimeout(r, store.latency));
      if (options?.signal?.aborted)
        return { ok: false, error: new MuharrirError("E_ABORTED", "Aborted.") };
      return ok(docs.get(docId) ?? null);
    },
    async save(docId, value) {
      calls.push(`save:${docId}`);
      if (failures > 0) {
        failures -= 1;
        return { ok: false, error: new MuharrirError("E_STORE", "Offline.") };
      }
      docs.set(docId, value);
      emit(docId, value);
      return ok(undefined);
    },
    async list(query, options) {
      calls.push(`list:${query.search}`);
      if (options?.signal?.aborted)
        return { ok: false, error: new MuharrirError("E_ABORTED", "Aborted.") };
      const needle = query.search.trim().toLowerCase();
      const hits = [...docs.entries()]
        .map(([id, d]) => ({ id, title: d.title ?? null }))
        .filter((d) => needle === "" || (d.title ?? d.id).toLowerCase().includes(needle))
        .slice(0, query.limit ?? 20);
      return ok(hits);
    },
    subscribe(docId, onChange) {
      const set = listeners.get(docId) ?? new Set();
      set.add(onChange);
      listeners.set(docId, set);
      return () => set.delete(onChange);
    },
  };
  return store;
}

const DOC = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "مرحبا" }] }],
};

/** Contract every `NestedDocumentStore` must satisfy (missing → `ok(null)`, save/load round-trip, optional subscribe). */
export function nestedStoreContract(
  name: string,
  make: () => NestedDocumentStore | Promise<NestedDocumentStore>,
): void {
  describe(`NestedDocumentStore contract: ${name}`, () => {
    it("a missing document loads as ok(null), never throws", async () => {
      const store = await make();
      const r = await store.load("missing");
      expect(r.ok && r.value).toBeNull();
    });

    it("save then load round-trips the document and the title (incl. Arabic)", async () => {
      const store = await make();
      const saved = await store.save("a", { doc: DOC, title: "عنوان" });
      expect(saved.ok).toBe(true);
      const r = await store.load("a");
      expect(r.ok && r.value).toEqual({ doc: DOC, title: "عنوان" });
    });

    it("subscribers hear about saves and stop after unsubscribing", async () => {
      const store = await make();
      if (!store.subscribe) return;
      const seen: (NestedDocument | null)[] = [];
      const off = store.subscribe("s", (v) => seen.push(v));
      await store.save("s", { doc: DOC });
      off();
      await store.save("s", { doc: DOC, title: "later" });
      expect(seen).toHaveLength(1);
    });
  });
}
