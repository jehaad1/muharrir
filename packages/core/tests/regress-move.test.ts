// @vitest-environment jsdom
import { press } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { createEditor } from "../src/index.ts";

const para = (id: string): object => ({
  type: "paragraph",
  content: [{ type: "text", text: "alpha" }],
  attrs: { id },
});
const item = (id: string, pid: string): object => ({
  type: "listItem",
  content: [para(pid)],
  attrs: { id },
});
const DOC = {
  type: "doc",
  content: [
    {
      type: "orderedList",
      content: [item("ND23456789AB", "MD23456789AB"), item("JD23456789AB", "ID23456789AB")],
      attrs: { id: "OD23456789AB" },
    },
  ],
};

describe("EC-BHV-27 regression: moving blocks after duplicate/outdent", () => {
  it("Mod-d, Shift-↑, Shift-Tab, Mod-Shift-↓, Enter never throws and leaves a valid selection", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({ preset: "blocks", content: DOC as never });
    e.mount(el);
    e.selection.set(2729 % e.tiptap.state.doc.content.size);
    const keys: [string, { mod?: boolean; shift?: boolean }][] = [
      ["d", { mod: true }],
      ["ArrowUp", { shift: true }],
      ["Tab", { shift: true }],
      ["ArrowDown", { mod: true, shift: true }],
      ["Enter", {}],
    ];
    for (const [key, mods] of keys) {
      expect(() => press(e, key, mods)).not.toThrow();
      const sel = e.tiptap.state.selection;
      expect(sel.to <= e.tiptap.state.doc.content.size).toBe(true);
      expect(() => e.tiptap.state.doc.check()).not.toThrow();
    }
    e.destroy();
  });
});
