// @vitest-environment jsdom
import { press } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import { blockIdKey } from "../src/ids/block-id-plugin.ts";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const li = (id: string, pid: string, text: string) =>
  build.node("listItem", { id }, build.node("paragraph", { id: pid }, build.text(text)));
const realCounts = (e: MuharrirEditor): Map<string, number> => {
  const out = new Map<string, number>();
  e.tiptap.state.doc.descendants((n) => {
    const id = n.attrs["id"];
    if (typeof id === "string") out.set(id, (out.get(id) ?? 0) + 1);
  });
  return out;
};

describe("EC-BHV-27 regression · the id index counts a node overlapping several step ranges once", () => {
  it("indent then outdent a list item, then duplicate the selected blocks: ids stay unique and the index matches the document", () => {
    // Found by the behavior fuzz (seed -1115979166): sink + lift left an id counted twice as removed.
    const doc = build.doc(
      build.node(
        "orderedList",
        { id: "sE23456789AB" },
        li("nE23456789AB", "mE23456789AB", "alpha"),
        li("pE23456789AB", "oE23456789AB", "beta"),
        li("rE23456789AB", "qE23456789AB", "gamma"),
      ),
    );
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({ preset: "blocks", content: doc });
    e.mount(el);
    open.push(e);
    e.selection.set(15);
    for (const [key, mods] of [
      ["Tab", {}],
      ["Tab", { shift: true }],
      ["Enter", {}],
      ["a", { mod: true }],
      ["d", { mod: true }],
    ] as const) {
      press(e, key, mods);
      const index = blockIdKey.getState(e.tiptap.state);
      for (const [id, count] of realCounts(e)) {
        expect(index?.get(id), `index for ${id} after ${key}`).toBe(count);
        expect(count, `duplicate id ${id} after ${key}`).toBe(1);
      }
    }
  });
});
