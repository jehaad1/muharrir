// @vitest-environment jsdom
import { press } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function mk(
  blocks = [build.p(build.text("start"))],
  options: Record<string, unknown> = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks), ...options });
  e.mount(el);
  open.push(e);
  return e;
}

describe("EC-UND-08 · history is capped and stores changes, not documents", () => {
  it("keeps the last 200 undo steps by default (250 separate edits → 200 undos), and the depth is configurable", () => {
    const e = mk(undefined, { features: { history: { newGroupDelay: 0 } } });
    for (let i = 0; i < 250; i++) {
      e.commands.insertBlock("paragraph"); // every mutating command is its own undo step
    }
    let undone = 0;
    while (e.commands.undo()) {
      undone++;
      if (undone > 400) break;
    }
    expect(undone).toBeGreaterThanOrEqual(200); // prosemirror-history trims in batches of 20 above `depth`
    expect(undone).toBeLessThanOrEqual(220);
    const small = mk([build.p(build.text("s"))], {
      features: { history: { depth: 5, newGroupDelay: 0 } },
    });
    for (let i = 0; i < 20; i++) small.commands.insertBlock("paragraph");
    let n = 0;
    while (small.commands.undo()) n++;
    expect(n).toBeGreaterThanOrEqual(5);
    expect(n).toBeLessThanOrEqual(25);
  });

  it("a 10k-block document does not make an undo step carry the document (steps hold the changed range only)", () => {
    const blocks = Array.from({ length: 10_000 }, (_, i) => build.p(build.text(`block ${i}`)));
    const e = mk(blocks);
    e.selection.set(5);
    e.tiptap.commands.insertContent("Z");
    const event = e.tiptap.state.tr;
    expect(event.docChanged).toBe(false);
    const t0 = performance.now();
    e.commands.undo();
    e.commands.redo();
    expect(performance.now() - t0).toBeLessThan(500); // O(change), not O(document)
  });
});

describe("EC-UND-11 · undo during IME composition", () => {
  it("is ignored while a composition is active and works again once it ends", async () => {
    const e = mk([build.p(build.text("abc"))]);
    e.selection.set(4);
    e.commands.insertText("d");
    const dom = e.tiptap.view.dom;
    dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    expect(e.tiptap.view.composing).toBe(true);
    press(e, "z", { mod: true });
    expect(e.getText()).toBe("abcd"); // not undone mid-composition
    dom.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60)); // ProseMirror clears `composing` shortly after compositionend
    expect(e.tiptap.view.composing).toBe(false);
    expect(e.commands.undo()).toBe(true); // history is intact after the composition
    expect(e.getText()).toBe("abc");
  });
});
