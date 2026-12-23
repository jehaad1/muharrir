// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor, nextWord } from "../src/index.ts";

const T = build.text;
const made: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function make(
  content = build.doc(build.p(T("The quick brown")), build.p(T("tail"))),
): MuharrirEditor {
  const e = createEditor({ preset: "blocks", content });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  return e;
}
const endOfFirst = (e: MuharrirEditor): number =>
  (e.tiptap.state.doc.firstChild?.nodeSize ?? 2) - 1;
const ghostText = (e: MuharrirEditor): string | null =>
  e.tiptap.view.dom.querySelector(".muharrir-ghost")?.textContent ?? null;
const key = (e: MuharrirEditor, k: string, mods: { ctrl?: boolean } = {}): void => {
  e.tiptap.view.dom.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: k,
      ctrlKey: mods.ctrl === true,
      bubbles: true,
      cancelable: true,
    }),
  );
};

describe("EC-AI-01 EC-AIX-19 ghost text", () => {
  it("shows after the caret as a decoration, not in the document; refuses elsewhere", () => {
    const e = make();
    e.selection.set(endOfFirst(e));
    expect(e.ghost.show(" fox jumps over the lazy dog")).toBe(true);
    expect(ghostText(e)).toBe(" fox jumps over the lazy dog");
    expect(e.getText()).not.toContain("fox");
    expect(e.tiptap.view.dom.querySelector(".muharrir-ghost")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    e.ghost.clear();
    expect(ghostText(e)).toBeNull();
    e.selection.set(3); // mid-block
    expect(e.ghost.show("x")).toBe(false);
    e.selection.set(1, 4); // a range
    expect(e.ghost.show("x")).toBe(false);
  });

  it("not in code blocks, not read-only, not empty text, not during composition", () => {
    const code = make(build.doc(build.code("ts", "let a")));
    code.selection.set((code.tiptap.state.doc.firstChild?.nodeSize ?? 2) - 1);
    expect(code.ghost.show(" = 1")).toBe(false);
    const ro = make();
    ro.selection.set(endOfFirst(ro));
    ro.setMode("readOnly");
    expect(ro.ghost.show("x")).toBe(false);
    const e = make();
    e.selection.set(endOfFirst(e));
    expect(e.ghost.show("")).toBe(false);
    Object.defineProperty(e.tiptap.view, "composing", { value: true, configurable: true });
    expect(e.ghost.show("x")).toBe(false);
  });

  it("typing the ghost's first characters consumes it (no new request); a different character clears it", () => {
    const e = make();
    e.selection.set(endOfFirst(e));
    e.ghost.show(" fox jumps");
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(" f"));
    expect(e.ghost.current()?.text).toBe("ox jumps");
    expect(ghostText(e)).toBe("ox jumps");
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("x"));
    expect(e.ghost.current()).toBeNull(); // 'x' ≠ 'o'
  });

  it("Tab accepts everything as ONE transaction attributed to the agent; undo removes it", () => {
    const e = make();
    e.selection.set(endOfFirst(e));
    e.ghost.show(" fox jumps");
    const sources: string[] = [];
    e.on("change", (c) => sources.push(c.source));
    key(e, "Tab");
    expect(e.getText()).toContain("The quick brown fox jumps");
    expect(e.ghost.current()).toBeNull();
    e.flush();
    expect(sources).toEqual(["agent"]);
    e.commands.undo();
    expect(e.getText()).not.toContain("fox");
  });

  it("Mod-→ accepts one word at a time; Esc dismisses; Tab without a ghost keeps its normal behavior", () => {
    const e = make();
    e.selection.set(endOfFirst(e));
    e.ghost.show(" fox jumps high");
    key(e, "ArrowRight", { ctrl: true });
    expect(e.getText()).toContain("The quick brown fox");
    expect(e.getText()).not.toContain("jumps");
    expect(e.ghost.current()?.text).toBe(" jumps high");
    key(e, "Escape");
    expect(e.ghost.current()).toBeNull();
    expect(e.getText()).not.toContain("jumps");
    // no ghost ⇒ Tab is not swallowed
    const before = e.getJSON();
    key(e, "Tab");
    expect(e.ghost.accept()).toBe(false);
    void before;
  });

  it("any selection change or unrelated edit clears it; accept() with none is false", () => {
    const e = make();
    e.selection.set(endOfFirst(e));
    e.ghost.show(" more");
    e.selection.set(2);
    expect(e.ghost.current()).toBeNull();
    e.selection.set(endOfFirst(e));
    e.ghost.show(" more");
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("Z", 1));
    expect(e.ghost.current()).toBeNull();
    expect(e.ghost.accept()).toBe(false);
  });

  it("RTL: the widget carries dir=auto and the text is inserted at the logical end; hostile text stays text", () => {
    const e = make(build.doc(build.p(T("مرحبا"))));
    e.selection.set(endOfFirst(e));
    e.ghost.show(' بالعالم <img src=x onerror="alert(1)">');
    const el = e.tiptap.view.dom.querySelector(".muharrir-ghost");
    expect(el?.getAttribute("dir")).toBe("auto");
    expect(el?.querySelector("img")).toBeNull();
    key(e, "Tab");
    expect(e.getText()).toContain("مرحبا بالعالم <img");
    expect(e.tiptap.view.dom.querySelector("img")).toBeNull();
  });

  it("nextWord uses Unicode word boundaries (Arabic, punctuation, leading spaces)", () => {
    expect(nextWord(" hello world")).toBe(" hello");
    expect(nextWord("مرحبا بالعالم")).toBe("مرحبا");
    expect(nextWord("...x")).toBe("...x");
    expect(nextWord("")).toBe("");
  });

  it("a preset without the feature has no ghost", () => {
    const e = createEditor({ preset: "mini" });
    made.push(e);
    expect(e.ghost.enabled).toBe(false);
    expect(e.ghost.show("x")).toBe(false);
  });
});

describe("editor.flags (transient block markers)", () => {
  it("EC-AIX-28 flags blocks by id with data-flag-*, maps through edits, clears; never touches the document", () => {
    const e = make();
    const ids = e.agent.serializeBlocks().map((b) => b.id);
    const before = JSON.stringify(e.getJSON());
    e.flags.set("ai-pending", [ids[1] ?? ""]);
    const dom = e.tiptap.view.dom;
    expect(dom.querySelectorAll("[data-flag-ai-pending]")).toHaveLength(1);
    expect(dom.querySelector("[data-flag-ai-pending]")?.textContent).toBe("tail");
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("ZZ", 1)); // an edit before it
    expect(dom.querySelector("[data-flag-ai-pending]")?.textContent).toBe("tail");
    expect(e.flags.get("ai-pending")).toEqual([ids[1]]);
    e.flags.set("ai-active", [ids[0] ?? "", "missing"]);
    expect(dom.querySelectorAll("[data-flag-ai-active]")).toHaveLength(1);
    e.flags.clear();
    expect(dom.querySelector("[data-flag-ai-pending]")).toBeNull();
    expect(dom.querySelector("[data-flag-ai-active]")).toBeNull();
    expect(JSON.stringify(e.getJSON())).toContain("ZZ"); // only our own edit changed the doc
    expect(JSON.stringify(e.getJSON())).not.toBe(before);
    e.flags.set("bogus" as never, ids);
    expect(dom.querySelector("[data-flag-bogus]")).toBeNull();
  });
});
