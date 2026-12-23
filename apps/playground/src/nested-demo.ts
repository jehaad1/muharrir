import {
  defineNestedEditorBlock,
  type JSONObject,
  type NestedDocument,
  type NestedDocumentStore,
} from "@muharrir/core";

/** A card with its own mini editor; the child document lives in the node (`?nested` fixture). */
export const noteCard = defineNestedEditorBlock({
  id: "noteCard",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
  label: "Note card",
  // `?nested&proxy`: the parent's undo steps through the card's snapshots (EC-NST-30).
  history:
    typeof location !== "undefined" && location.search.includes("proxy") ? "proxy" : "isolated",
});

/** A block that references a stored document by id (a "synced block"); the child may embed the same block. */
export const syncedBlock = defineNestedEditorBlock({
  id: "syncedBlock",
  storage: { kind: "reference" },
  editor: { preset: "blocks" },
  lazy: "visible",
  maxDepth: 3,
});

const para = (text: string): JSONObject => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const docOf = (...content: JSONObject[]): JSONObject => ({ type: "doc", content });
const ref = (docId: string): JSONObject => ({ type: "syncedBlock", attrs: { docId } });

const seed: Record<string, NestedDocument> = {
  plain: {
    title: "Shared snippet",
    doc: docOf(para("Shared snippet: edited once, shown everywhere.")),
  },
  intro: { title: "Intro", doc: docOf(para("Intro document."), ref("loop")) },
  loop: { title: "Loop", doc: docOf(para("Loop document."), ref("intro")) },
};

/** An in-memory store with change notifications (the production store is the host's backend). */
export function demoNestedStore(): NestedDocumentStore & {
  readonly docs: Map<string, NestedDocument>;
} {
  const docs = new Map(Object.entries(seed));
  const listeners = new Map<string, Set<(v: NestedDocument | null) => void>>();
  return {
    docs,
    async load(docId) {
      return { ok: true, value: docs.get(docId) ?? null };
    },
    async save(docId, value) {
      docs.set(docId, value);
      for (const cb of [...(listeners.get(docId) ?? [])]) cb(value);
      return { ok: true, value: undefined };
    },
    async list(query) {
      const needle = query.search.toLowerCase();
      const hits = [...docs.entries()]
        .map(([id, d]) => ({ id, title: d.title ?? null }))
        .filter((d) => needle === "" || (d.title ?? d.id).toLowerCase().includes(needle));
      return { ok: true, value: hits.slice(0, query.limit ?? 20) };
    },
    subscribe(docId, cb) {
      const set = listeners.get(docId) ?? new Set();
      set.add(cb);
      listeners.set(docId, set);
      return () => set.delete(cb);
    },
  };
}

/** Blocks inserted into the article by `?nested`. */
export const nestedBlocks = (extra: { readonly pick?: boolean } = {}): JSONObject[] => [
  {
    type: "noteCard",
    attrs: { doc: docOf(para("A card with its own editor.")), label: "Note card" },
  },
  { type: "syncedBlock", attrs: { docId: "plain", title: "Shared snippet" } },
  { type: "syncedBlock", attrs: { docId: "intro", title: "Intro" } },
  { type: "syncedBlock", attrs: { docId: "ghost", title: "Ghost" } },
  // `?nested&pick`: a reference block with no document yet shows the picker.
  ...(extra.pick ? [{ type: "syncedBlock", attrs: { docId: null } }] : []),
];
