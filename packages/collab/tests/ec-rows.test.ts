// @vitest-environment jsdom
import { build, createEditor, createSearchEngine, type JSONObject } from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { yjsSync } from "../src/index.ts";
import { bridge, type Client, client, sleep } from "./helpers.ts";

const T = build.text;
const clients: Client[] = [];
const make = (...a: Parameters<typeof client>): Client => {
  const c = client(...a);
  clients.push(c);
  return c;
};
afterEach(() => {
  for (const c of clients.splice(0)) c.editor.destroy();
  document.body.replaceChildren();
});
const json = (c: Client): string => JSON.stringify(c.editor.getJSON({ compact: false }));
const textOf = (c: Client): string => c.editor.getText();

const cell = (text: string): JSONObject => ({ type: "tableCell", content: [build.p(T(text))] });
const grid = (n: number, m: number): JSONObject => ({
  type: "table",
  content: Array.from({ length: n }, (_, r) => ({
    type: "tableRow",
    content: Array.from({ length: m }, (_, c) => cell(`${r}${c}`)),
  })),
});

/** Position of the first table cell whose text is exactly `text`. */
function cellPos(c: Client, text: string): number {
  let found = -1;
  c.editor.tiptap.state.doc.descendants((n, pos) => {
    if (found < 0 && n.type.name === "tableCell" && n.textContent === text) found = pos;
  });
  if (found < 0) throw new Error(`cell "${text}" not found`);
  return found;
}
/** Widths of every row of the first table. */
function rowWidths(c: Client): number[] {
  const out: number[] = [];
  let done = false;
  c.editor.tiptap.state.doc.descendants((n) => {
    if (n.type.name === "table" && !done) {
      n.forEach((r) => {
        out.push(r.childCount);
      });
      done = true;
    }
    return !done;
  });
  return out;
}

/** Two clients on one document; the seed travels once, then delivery is controlled by the returned network. */
async function pair(content: () => JSONObject) {
  const a = make({ seed: { creator: true, content } });
  const b = make();
  const net = { partitioned: false };
  const link = bridge([a.doc, b.doc], () => 0.5, net, false);
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), "remote");
  await link.drain();
  return { a, b, net, link };
}

describe("EC-SYN-01 · history and collab both configured", () => {
  it("asking for the PM history feature next to a sync adapter still removes it; undo/redo belong to the Yjs UndoManager", () => {
    const sync = yjsSync({ doc: new Y.Doc() });
    const editor = createEditor({ preset: "blocks", features: { history: true }, sync });
    const el = document.createElement("div");
    document.body.append(el);
    editor.mount(el);
    try {
      expect(editor.features.has("history")).toBe(false);
      expect(sync.capabilities.undo).toBe("yjs");
    } finally {
      editor.destroy();
    }
  });
});

describe("EC-SYN-03 · a peer with a newer schemaVersion", () => {
  it("makes this client read-only and it never writes: typing is refused and no Yjs update leaves the document", () => {
    const mine = make({ version: { schema: 1 } });
    mine.sync.awareness.states.set(999, { schemaVersion: 2 });
    mine.sync.awareness.emit("change", [{ added: [999], updated: [], removed: [] }, "remote"]);
    expect(mine.editor.mode).toBe("readOnly");
    const before = textOf(mine);
    let updates = 0;
    mine.doc.on("update", () => {
      updates += 1;
    });
    mine.editor.selection.set(1);
    mine.editor.tiptap.commands.insertContent("must not be written");
    expect(textOf(mine)).toBe(before);
    expect(updates).toBe(0);
  });
});

describe("EC-SYN-07 · concurrent creation of a block with the same id", () => {
  it("two clients create a block with one id while partitioned: after the merge ids are unique and both clients agree", async () => {
    const { a, b, net, link } = await pair(() => build.doc(build.p(T("seed"))));
    net.partitioned = true;
    // `blocks.insert` mints fresh ids, so the clone is written as a raw node that keeps its id (what a paste of the
    // same copied block does in two tabs).
    const clone = (text: string): JSONObject => ({
      type: "paragraph",
      attrs: { id: "SAMEIDSAMEID" },
      content: [T(text)],
    });
    for (const [c, text] of [
      [a, "from A"],
      [b, "from B"],
    ] as const)
      expect(
        c.editor.tiptap.commands.insertContentAt(
          c.editor.tiptap.state.doc.content.size,
          clone(text),
        ),
      ).toBe(true);
    // Walk the document: `blocks.list()` is keyed by id and would hide the very duplicates this row is about.
    const ids = (c: Client): string[] => {
      const out: string[] = [];
      c.editor.tiptap.state.doc.descendants((n) => {
        if (typeof n.attrs["id"] === "string") out.push(n.attrs["id"]);
      });
      return out;
    };
    expect(ids(a)).toContain("SAMEIDSAMEID"); // both really created the same id
    expect(ids(b)).toContain("SAMEIDSAMEID");
    await link.drain();
    await sleep(50);
    await link.drain();
    await sleep(50);
    expect(json(a)).toBe(json(b));
    expect(ids(a)).toHaveLength(3); // seed + both clones survive
    expect(new Set(ids(a)).size).toBe(3);
    expect(textOf(a)).toContain("from A");
    expect(textOf(a)).toContain("from B");
  });
});

describe("EC-TBL-17 · A adds a column while B edits a cell", () => {
  it("converges, every row keeps the same width and B's text survives in its cell", async () => {
    const { a, b, net, link } = await pair(() => build.doc(grid(2, 2)));
    net.partitioned = true;
    a.editor.tiptap.commands.setTextSelection(cellPos(a, "00") + 2);
    expect(a.editor.commands.addColumnAfter()).toBe(true);
    b.editor.tiptap.commands.setTextSelection(cellPos(b, "11") + 2);
    b.editor.tiptap.commands.insertContent("EDIT");
    expect(rowWidths(a)).toEqual([3, 3]); // really concurrent: neither has seen the other's change
    expect(rowWidths(b)).toEqual([2, 2]);
    await link.drain();
    await sleep(50);
    await link.drain();
    await sleep(50);
    expect(json(a)).toBe(json(b));
    expect(rowWidths(a)).toEqual([3, 3]);
    expect(textOf(a)).toContain("EDIT");
    expect(textOf(a)).toContain("00");
    expect(textOf(a)).toContain("01");
    expect(textOf(a)).toContain("10");
  });
});

describe("EC-UND-03 · undo and redo in collab mode", () => {
  it("undo reverts only the local change, redo brings it back, and the peer's text is never touched", async () => {
    const { a, b, link } = await pair(() => build.doc(build.p(T("base"))));
    a.editor.selection.set(1);
    a.editor.tiptap.commands.insertContent("AAA ");
    await link.drain();
    b.editor.selection.set(b.editor.tiptap.state.doc.content.size - 1);
    b.editor.tiptap.commands.insertContent(" BBB");
    await link.drain();
    await sleep(20);
    expect(textOf(a)).toContain("AAA");
    expect(textOf(a)).toContain("BBB");

    a.editor.commands.undo();
    await link.drain();
    await sleep(20);
    expect(textOf(a)).not.toContain("AAA");
    expect(textOf(b)).not.toContain("AAA");
    expect(textOf(b)).toContain("BBB");

    a.editor.commands.redo();
    await link.drain();
    await sleep(20);
    expect(textOf(a)).toContain("AAA");
    expect(textOf(b)).toContain("AAA");
    expect(textOf(b)).toContain("BBB");

    // The peer's own undo takes back its own text only.
    b.editor.commands.undo();
    await link.drain();
    await sleep(20);
    expect(textOf(a)).toContain("AAA");
    expect(textOf(a)).not.toContain("BBB");
    expect(json(a)).toBe(json(b));
  });
});

describe("EC-FND-24 · find and replace while collaborating", () => {
  const seed = (): JSONObject =>
    build.doc(build.p(T("foo one")), build.p(T("two foo")), build.p(T("tail")));
  const key = (c: Client): string[] =>
    c.editor.search.results().matches.map((m) => `${m.blockId}:${m.offset}:${m.from}:${m.to}`);

  it("remote edits during an active session keep counts, positions and highlights in step with a full scan", async () => {
    const { a, b, link } = await pair(seed);
    expect(a.editor.search.setQuery({ term: "foo" }).total).toBe(2);
    b.editor.selection.set(1);
    b.editor.tiptap.commands.insertContent("foo foo ");
    await link.drain();
    await sleep(20);
    expect(a.editor.search.results().total).toBe(4);
    const engine = createSearchEngine();
    expect(key(a)).toEqual(
      engine
        .search(a.editor.tiptap.state.doc, { term: "foo" })
        .matches.map((m) => `${m.blockId}:${m.offset}:${m.from}:${m.to}`),
    );
    const size = a.editor.tiptap.state.doc.content.size;
    const h = a.editor.search.highlights();
    expect(
      h?.matches.every(
        (m) => m.to <= size && a.editor.tiptap.state.doc.textBetween(m.from, m.to) === "foo",
      ),
    ).toBe(true);
    // The remote client deletes a block that holds a hit: the count follows.
    b.editor.blocks.remove(b.editor.blocks.list()[1]?.id ?? ("" as never));
    await link.drain();
    await sleep(20);
    expect(a.editor.search.results().total).toBe(3);
  });

  it("concurrent replace-all on both clients converges, leaves no hit behind and each replace is one local undo step", async () => {
    const { a, b, net, link } = await pair(seed);
    net.partitioned = true;
    for (const c of [a, b]) {
      c.editor.search.setQuery({ term: "foo" });
      c.editor.search.setReplacement({
        text: "bar",
        mode: "literal",
        preserveCase: false,
        inheritMarks: "first",
      });
      expect(c.editor.search.replaceAll().replaced).toBe(2);
    }
    await link.drain();
    await sleep(50);
    await link.drain();
    await sleep(50);
    expect(json(a)).toBe(json(b));
    expect(textOf(a)).not.toContain("foo");
    expect(textOf(a)).toContain("bar");
    a.editor.search.setQuery({ term: "foo" });
    expect(a.editor.search.results().total).toBe(0);
    a.editor.commands.undo();
    await link.drain();
    await sleep(20);
    expect(json(a)).toBe(json(b));
  });
});
