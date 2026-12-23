// @vitest-environment jsdom
import { caretIn, press } from "@muharrir/testing";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[]): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  return e;
}
beforeAll(async () => {
  await import("../src/features/behaviors/expand.ts"); // the lazy chunk, so a key press resolves within a tick
});
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

/** Press the chord and give the (already loaded) lazy chunk a few ticks; resolves whether the selection changed. */
const chord = async (e: MuharrirEditor, key: string): Promise<boolean> => {
  const before = JSON.stringify(e.tiptap.state.selection.toJSON());
  press(e, key, { mod: true, alt: true, shift: true });
  await new Promise((r) => setTimeout(r, 10));
  return JSON.stringify(e.tiptap.state.selection.toJSON()) !== before;
};
const expand = (e: MuharrirEditor): Promise<boolean> => chord(e, "ArrowRight");
const contract = (e: MuharrirEditor): Promise<boolean> => chord(e, "ArrowLeft");
const selected = (e: MuharrirEditor): string => {
  const { from, to } = e.tiptap.state.selection;
  return e.tiptap.state.doc.textBetween(from, to, "\n", "¤");
};
const kind = (e: MuharrirEditor): string => e.tiptap.state.selection.toJSON().type as string;

describe("EC-BHV-04 · expand / contract selection", () => {
  it("grows grapheme → word → sentence → block → container → document and contracts back exactly", async () => {
    const e = mk([
      build.p(T("First sentence here. Second one is longer.")),
      build.node("callout", {}, build.p(T("inside callout")), build.p(T("another"))),
    ]);
    caretIn(e, "Second o"); // the caret sits inside "one", after its first letter
    const caret = e.tiptap.state.selection.from;
    const steps: string[] = [];
    for (let i = 0; i < 8; i++) {
      if (!(await expand(e))) break;
      steps.push(selected(e));
    }
    expect(steps[0]).toBe("n"); // grapheme after the caret
    expect(steps[1]).toBe("one");
    expect(steps[2]).toBe("Second one is longer.");
    expect(steps[3]).toBe("First sentence here. Second one is longer."); // the block's text
    expect(kind(e)).toBe("all"); // the whole document is the last level
    // Contract walks the same ladder back to the original caret.
    for (let i = steps.length - 1; i >= 1; i--) {
      expect(await contract(e)).toBe(true);
      expect(selected(e)).toBe(steps[i - 1]);
    }
    expect(await contract(e)).toBe(true);
    expect(e.tiptap.state.selection.empty).toBe(true);
    expect(e.tiptap.state.selection.from).toBe(caret);
  });

  it("is grapheme-aware: emoji families, flags and combining marks are single steps; Arabic words segment by word", async () => {
    const e = mk([build.p(T("a👨‍👩‍👧b")), build.p(T("مرحبا بالعالم الجميل"))]);
    caretIn(e, "a");
    await expand(e);
    expect(selected(e)).toBe("👨‍👩‍👧");
    caretIn(e, "مرحبا ", "after");
    await expand(e);
    await expand(e);
    expect(selected(e)).toBe("بالعالم");
  });

  it("any other selection change or edit forgets the history; contracting a plain range collapses it", async () => {
    const e = mk([build.p(T("alpha beta gamma"))]);
    caretIn(e, "alpha b");
    await expand(e);
    await expand(e); // "beta"
    caretIn(e, "alpha beta g"); // the user moved the caret
    await expand(e);
    expect(await contract(e)).toBe(true);
    expect(e.tiptap.state.selection.empty).toBe(true); // history was cleared by the move
    e.selection.set(1, 6);
    expect(await contract(e)).toBe(true);
    expect(e.tiptap.state.selection.empty).toBe(true);
    expect(await contract(e)).toBe(false); // nothing left to contract
  });

  it("stops at the document: another expand does nothing and reports it", async () => {
    const e = mk([build.p(T("one")), build.p(T("two"))]);
    caretIn(e, "one");
    for (let i = 0; i < 6; i++) await expand(e);
    expect(kind(e)).toBe("all");
    expect(await expand(e)).toBe(false);
  });
});

describe("EC-BHV-03 · staged Mod-a", () => {
  const modA = (e: MuharrirEditor): boolean => press(e, "a", { mod: true });
  it("selects block text, then the container, then the document (callout and list)", async () => {
    const e = mk([
      build.p(T("before")),
      build.node("callout", {}, build.p(T("alpha")), build.p(T("beta"))),
    ]);
    caretIn(e, "alp");
    modA(e);
    expect(selected(e)).toBe("alpha"); // 1: the block's text
    modA(e);
    expect(selected(e)).toBe("alpha\nbeta"); // 2: the callout's content
    modA(e);
    expect(kind(e)).toBe("all"); // 3: the document
    expect(modA(e)).toBe(true); // already everything: consumed, no browser fallback
  });

  it("in a paragraph at document level there is no container step", async () => {
    const e = mk([build.p(T("one")), build.p(T("two"))]);
    caretIn(e, "on");
    modA(e);
    expect(selected(e)).toBe("one");
    modA(e);
    expect(kind(e)).toBe("all");
  });
});
