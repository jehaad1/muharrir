import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { build, type JSONObject, mergeDocuments } from "../src/index.ts";

let counter = 0;
const fresh = (): string => `copy${(counter++).toString().padStart(8, "0")}`;
const block = (id: string, text: string, attrs: JSONObject = {}): JSONObject => ({
  type: "paragraph",
  attrs: { id, ...attrs },
  content: text === "" ? [] : [{ type: "text", text }],
});
const doc = (...blocks: JSONObject[]): JSONObject => build.doc(...blocks);
const list = (id: string, ...items: [string, string][]): JSONObject => ({
  type: "bulletList",
  attrs: { id },
  content: items.map(([iid, text]) => ({
    type: "listItem",
    attrs: { id: iid },
    content: [block(`${iid}p`, text)],
  })),
});
const textsOf = (d: JSONObject): string[] =>
  ((d["content"] as JSONObject[]) ?? []).map(
    (b) => ((b["content"] as { text?: string }[] | undefined)?.[0]?.text ?? "") as string,
  );
const idsOf = (d: JSONObject): string[] =>
  ((d["content"] as JSONObject[]) ?? []).map((b) => String((b["attrs"] as JSONObject)["id"]));
const base = doc(
  block("a", "alpha"),
  block("b", "bravo"),
  block("c", "charlie"),
  block("d", "delta"),
);
const merge = (m: JSONObject, t: JSONObject, o = {}) =>
  mergeDocuments(base, m, t, { newId: fresh, ...o });

describe("EC-STO-23 · block-level three-way merge of local edits and a remote update", () => {
  it("edits to different blocks combine; nothing conflicts", () => {
    const mine = doc(
      block("a", "alpha MINE"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const theirs = doc(
      block("a", "alpha"),
      block("b", "bravo"),
      block("c", "charlie THEIRS"),
      block("d", "delta"),
    );
    const r = merge(mine, theirs);
    expect(textsOf(r.json)).toEqual(["alpha MINE", "bravo", "charlie THEIRS", "delta"]);
    expect(r.conflicts).toEqual([]);
    expect(r.stats).toMatchObject({ mine: 1, theirs: 1 });
  });

  it("the same block edited differently is reported and neither version is lost (`both`)", () => {
    const mine = doc(
      block("a", "alpha MINE"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const theirs = doc(
      block("a", "alpha THEIRS"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const r = merge(mine, theirs);
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0]).toMatchObject({ id: "a", kind: "edit-edit", kept: "both" });
    expect(textsOf(r.json)).toEqual(["alpha MINE", "alpha THEIRS", "bravo", "charlie", "delta"]);
    expect(new Set(idsOf(r.json)).size).toBe(5); // the copy has a fresh id
    expect(merge(mine, theirs, { onConflict: "mine" }).json["content"]).toHaveLength(4);
    expect(textsOf(merge(mine, theirs, { onConflict: "theirs" }).json)[0]).toBe("alpha THEIRS");
  });

  it("an attribute change on one side and a text change on the other combine inside one block", () => {
    const mine = doc(
      block("a", "alpha", { textAlign: "center" }),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const theirs = doc(
      block("a", "alpha edited"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const r = merge(mine, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.json["content"]).toMatchObject([
      { attrs: { id: "a", textAlign: "center" }, content: [{ text: "alpha edited" }] },
      expect.anything(),
      expect.anything(),
      expect.anything(),
    ]);
  });

  it("added blocks from both sides stay where they were added; a one-sided delete deletes", () => {
    const mine = doc(
      block("a", "alpha"),
      block("m", "mine new"),
      block("b", "bravo"),
      block("c", "charlie"),
    );
    const theirs = doc(
      block("a", "alpha"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
      block("t", "theirs new"),
    );
    const r = merge(mine, theirs);
    // mine deleted `d` (theirs left it alone) and added `m`; theirs added `t` after `d`
    expect(idsOf(r.json)).toEqual(["a", "m", "b", "c", "t"]);
    expect(r.conflicts).toEqual([]);
  });

  it("an edit against a delete is a conflict that keeps the edit", () => {
    const mine = doc(
      block("a", "alpha"),
      block("b", "bravo EDITED"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const theirs = doc(block("a", "alpha"), block("c", "charlie"), block("d", "delta"));
    const r = merge(mine, theirs);
    expect(r.conflicts[0]).toMatchObject({ id: "b", kind: "edit-delete", kept: "mine" });
    expect(textsOf(r.json)).toContain("bravo EDITED");
    const reverse = merge(theirs, mine);
    expect(reverse.conflicts[0]).toMatchObject({ id: "b", kind: "delete-edit", kept: "theirs" });
    expect(textsOf(reverse.json)).toContain("bravo EDITED");
    expect(textsOf(merge(mine, theirs, { onConflict: "theirs" }).json)).not.toContain(
      "bravo EDITED",
    );
  });

  it("a reorder on one side is kept when the other side only edited; both reordering is reported", () => {
    const moved = doc(
      block("d", "delta"),
      block("a", "alpha"),
      block("b", "bravo"),
      block("c", "charlie"),
    );
    const edited = doc(
      block("a", "alpha"),
      block("b", "bravo EDIT"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const r = merge(moved, edited);
    expect(idsOf(r.json)).toEqual(["d", "a", "b", "c"]);
    expect(textsOf(r.json)).toContain("bravo EDIT");
    const other = doc(
      block("b", "bravo"),
      block("a", "alpha"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    expect(merge(moved, other).conflicts.map((c) => c.kind)).toEqual(["move-move"]);
  });

  it("list items inside one list merge item by item", () => {
    const b0 = doc(list("L", ["i1", "one"], ["i2", "two"], ["i3", "three"]));
    const mine = doc(list("L", ["i1", "one MINE"], ["i2", "two"], ["i3", "three"]));
    const theirs = doc(list("L", ["i1", "one"], ["i2", "two"], ["i3", "three"], ["i4", "four"]));
    const r = mergeDocuments(b0, mine, theirs, { newId: fresh });
    expect(r.conflicts).toEqual([]);
    const top = (r.json["content"] as JSONObject[])[0] as JSONObject;
    const items = (top["content"] as JSONObject[]).map((i) => JSON.stringify(i));
    expect(items).toHaveLength(4);
    expect(items[0]).toContain("one MINE");
    expect(items[3]).toContain("four");
  });

  it("never mutates its inputs", () => {
    const mine = doc(
      block("a", "alpha MINE"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const theirs = doc(
      block("a", "alpha THEIRS"),
      block("b", "bravo"),
      block("c", "charlie"),
      block("d", "delta"),
    );
    const snapshot = JSON.stringify([base, mine, theirs]);
    merge(mine, theirs);
    expect(JSON.stringify([base, mine, theirs])).toBe(snapshot);
  });

  it("property: with an unchanged side the other side wins exactly; identical sides merge to themselves; disjoint edits always combine", () => {
    const texts = fc.array(fc.string({ minLength: 0, maxLength: 12 }), {
      minLength: 3,
      maxLength: 12,
    });
    fc.assert(
      fc.property(texts, texts, fc.integer({ min: 0, max: 1000 }), (a, b, seed) => {
        const n = Math.min(a.length, b.length);
        const make = (t: string[]) =>
          doc(...Array.from({ length: n }, (_, i) => block(`b${i}`, t[i] ?? "")));
        const B = make(a);
        const T = make(b);
        expect(mergeDocuments(B, B, T, { newId: fresh }).json).toEqual(T);
        expect(mergeDocuments(B, T, B, { newId: fresh }).json).toEqual(T);
        expect(mergeDocuments(B, T, T, { newId: fresh }).conflicts).toEqual([]);
        // disjoint edits: mine edits even blocks, theirs odd blocks
        const mine = make(a.map((t, i) => (i % 2 === 0 ? `${t}-m${seed}` : t)));
        const theirs = make(a.map((t, i) => (i % 2 === 1 ? `${t}-t${seed}` : t)));
        const r = mergeDocuments(B, mine, theirs, { newId: fresh });
        expect(r.conflicts).toEqual([]);
        expect(textsOf(r.json)).toEqual(
          Array.from({ length: n }, (_, i) => `${a[i]}-${i % 2 === 0 ? "m" : "t"}${seed}`),
        );
      }),
      { numRuns: 60 },
    );
  });
});

describe("EC-STO-23 · reconcileRemote applies the merge to a live editor", () => {
  it("a remote update lands next to unsaved local edits as ONE undo step; clashes are reported and nothing is applied", async () => {
    const { createEditor, reconcileRemote } = await import("../src/index.ts");
    const e = createEditor({ preset: "blocks", content: base });
    const saved = e.getJSON(); // what the store holds: the editor's own JSON form
    const remoteEdit = (id: string, text: string): JSONObject => {
      const other = createEditor({ preset: "blocks", content: saved });
      other.blocks.update(id as never, { text } as never);
      const json = other.getJSON();
      other.destroy();
      return json;
    };
    const ids = e.blocks.list().map((b) => b.id);
    e.blocks.update(ids[0] as never, { text: "alpha MINE" } as never);
    const clean = reconcileRemote(e, saved, remoteEdit(ids[2] as string, "charlie THEIRS"), {
      newId: fresh,
    });
    expect(clean).toMatchObject({ applied: true, conflicts: [] });
    expect(e.getText()).toContain("alpha MINE");
    expect(e.getText()).toContain("charlie THEIRS");
    e.commands.undo(); // one step: back to before the merge, the local edit is still there
    expect(e.getText()).toContain("alpha MINE");
    expect(e.getText()).not.toContain("charlie THEIRS");
    const clash = reconcileRemote(e, saved, remoteEdit(ids[0] as string, "alpha THEIRS"), {
      newId: fresh,
    });
    expect(clash.applied).toBe(false);
    expect(clash.conflicts[0]).toMatchObject({ kind: "edit-edit" });
    expect(e.getText()).toContain("alpha MINE"); // untouched
    expect(e.getText()).not.toContain("alpha THEIRS");
    e.destroy();
  });
});
