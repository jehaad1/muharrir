// @vitest-environment jsdom
import { build, type JSONObject } from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { yjsPresence } from "../src/index.ts";
import { bridge, type Client, client, randomEdit, seededRandom, sleep } from "./helpers.ts";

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
const seedDoc = (): JSONObject => build.doc(build.p(T("shared seed")));
const idsOf = (c: Client): string[] => {
  const out: string[] = [];
  c.editor.tiptap.state.doc.descendants((n) => {
    if (typeof n.attrs["id"] === "string") out.push(n.attrs["id"]);
  });
  return out;
};

describe("Yjs adapter", () => {
  it("history guard: PM history is removed, undo/redo are the Yjs UndoManager's", () => {
    const a = make();
    expect(a.editor.features.has("history")).toBe(false);
    expect(typeof a.editor.commands.undo).toBe("function");
    expect(a.sync.capabilities.undo).toBe("yjs");
  });

  it("two clients converge, ids included; remote transactions get no ids assigned locally", async () => {
    const a = make({ seed: { creator: true, content: seedDoc } });
    const b = make();
    const net = bridge([a.doc, b.doc], () => 0.5, { partitioned: false }, false);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), "remote"); // initial sync
    await net.drain();
    expect(b.editor.getText()).toContain("shared seed");
    a.editor.selection.set(2);
    a.editor.tiptap.commands.insertContent("A ");
    b.editor.selection.set(b.editor.tiptap.state.doc.content.size - 1);
    b.editor.tiptap.commands.insertContent(" B");
    await net.drain();
    await sleep(10);
    expect(json(a)).toBe(json(b));
    expect(a.editor.getText()).toContain("A ");
    expect(a.editor.getText()).toContain(" B");
    expect(new Set(idsOf(a)).size).toBe(idsOf(a).length);
  });

  it("EC-UND-03 undo is local: it never reverts the other client's text", async () => {
    const a = make({ seed: { creator: true, content: seedDoc } });
    const b = make();
    const net = bridge([a.doc, b.doc], () => 0.5, { partitioned: false }, false);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), "remote");
    a.editor.selection.set(2);
    a.editor.tiptap.commands.insertContent("A! ");
    await net.drain();
    b.editor.selection.set(b.editor.tiptap.state.doc.content.size - 1);
    b.editor.tiptap.commands.insertContent(" B!");
    await net.drain();
    expect(a.editor.activeState().canUndo).toBe(true);
    a.editor.commands.undo();
    await net.drain();
    await sleep(10);
    expect(a.editor.getText()).not.toContain("A!");
    expect(a.editor.getText()).toContain("B!");
    expect(json(a)).toBe(json(b));
  });

  it("EC-SYN-02 seeding race: five clients open a new document, only the creator seeds ⇒ exactly one copy", async () => {
    const creator = make({ seed: { creator: true, content: seedDoc } });
    const others = [make({ seed: { creator: false, content: seedDoc } }), make(), make(), make()];
    const all = [creator, ...others];
    const net = bridge(
      all.map((c) => c.doc),
      seededRandom(5),
      { partitioned: false },
    );
    // The creator's seed arrives (the others never wrote a thing before syncing).
    await net.drain();
    for (const c of others) Y.applyUpdate(c.doc, Y.encodeStateAsUpdate(creator.doc), "remote");
    await sleep(20);
    for (const c of all) expect(c.editor.getText().match(/shared seed/g)).toHaveLength(1);
    expect(new Set(all.map(json)).size).toBe(1);
  });

  it("version gate: a peer on a newer schema makes this client read-only", () => {
    const awareness = new Awareness(new Y.Doc());
    const doc = new Y.Doc();
    const mine = make({ version: { schema: 1 } });
    void doc;
    void awareness;
    expect(mine.editor.mode).toBe("edit");
    // A peer announces schemaVersion 2 through the shared awareness.
    mine.sync.awareness.states.set(999, { schemaVersion: 2 });
    mine.sync.awareness.emit("change", [{ added: [999], updated: [], removed: [] }, "remote"]);
    expect(mine.editor.mode).toBe("readOnly");
  });

  it("presence: everyone but me, one entry per user id, deterministic colors", () => {
    const doc = new Y.Doc();
    const mine = new Awareness(doc);
    const presence = yjsPresence(mine, { id: "me", name: "Me" });
    mine.states.set(1001, { user: { id: "ada", name: "Ada" }, selection: null });
    mine.states.set(1002, {
      user: { id: "ada", name: "Ada" },
      selection: { start: { blockId: "b1", offset: 0 }, end: { blockId: "b1", offset: 3 } },
    });
    mine.states.set(1003, { user: { id: "bob", name: "Bob" }, typing: true });
    mine.emit("change", [{ added: [1001, 1002, 1003], updated: [], removed: [] }, "remote"]);
    const users = presence.users.getSnapshot();
    expect(users.map((u) => u.id)).toEqual(["ada", "bob"]);
    expect(users[0]?.selection?.end.offset).toBe(3); // the tab with a selection wins
    expect(users[1]?.typing).toBe(true);
    expect(users[0]?.color).toBe(yjsPresenceColor("ada"));
    presence.setLocal({ typing: true });
    expect((mine.getLocalState() as { typing?: boolean }).typing).toBe(true);
  });
});

function yjsPresenceColor(id: string): string {
  const doc = new Y.Doc();
  const a = new Awareness(doc);
  const p = yjsPresence(a, undefined);
  a.states.set(5, { user: { id, name: id } });
  a.emit("change", [{ added: [5], updated: [], removed: [] }, "remote"]);
  return p.users.getSnapshot()[0]?.color ?? "";
}

describe("EC-SYN Yjs convergence fuzz (hostile delivery)", () => {
  for (let seed = 1; seed <= Number(process.env["MUHARRIR_FUZZ_SEEDS"] ?? 30); seed++) {
    it(`seed ${seed}: 2–4 clients converge under delay, duplication, reordering and a partition`, async () => {
      const rand = seededRandom(seed * 104729);
      const n = 2 + Math.floor(rand() * 3);
      const net = { partitioned: false };
      const creator = make({ seed: { creator: true, content: seedDoc } });
      const rest = Array.from({ length: n - 1 }, () => make());
      const all = [creator, ...rest];
      for (const c of rest) Y.applyUpdate(c.doc, Y.encodeStateAsUpdate(creator.doc), "remote");
      const link = bridge(
        all.map((c) => c.doc),
        rand,
        net,
      );
      for (let step = 0; step < 24; step++) {
        net.partitioned = step >= 8 && step < 14;
        randomEdit((all[Math.floor(rand() * n)] as Client).editor, rand);
        if (rand() < 0.4) await sleep(Math.floor(rand() * 4));
      }
      await link.drain();
      await sleep(15);
      await link.drain();
      for (const c of all) expect(json(c)).toBe(json(all[0] as Client));
      for (const c of all) c.editor.tiptap.state.doc.check();
      const ids = idsOf(all[0] as Client);
      expect(new Set(ids).size).toBe(ids.length);
    }, 20_000);
  }
});
