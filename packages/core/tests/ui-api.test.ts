// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { build, createEditor } from "../src/index.ts";

const para = (t: string) => build.p(build.text(t));

describe("UI-facing editor API", () => {
  it("mounts, unmounts and re-mounts the same editor (React StrictMode safety); content survives", () => {
    const e = createEditor({ content: build.doc(para("hello")) });
    const host = document.createElement("div");
    document.body.append(host);
    expect(e.isMounted).toBe(false);
    e.mount(host);
    e.mount(host);
    expect(e.isMounted).toBe(true);
    expect(host.querySelector(".ProseMirror")?.textContent).toBe("hello");
    e.unmount();
    expect(host.querySelector(".ProseMirror")).toBeNull();
    e.mount(host);
    expect(host.querySelector(".ProseMirror")?.textContent).toBe("hello");
    e.commands.selectAll();
    e.commands.toggleBold();
    expect(host.querySelector(".ProseMirror strong")?.textContent).toBe("hello");
    e.destroy();
  });

  it("sets accessible, direction-aware attributes on the editing surface", () => {
    const e = createEditor({
      locale: "ar",
      content: build.doc(para("مرحبا")),
      attributes: { class: "my-class" },
    });
    const host = document.createElement("div");
    e.mount(host);
    const dom = host.querySelector(".ProseMirror") as HTMLElement;
    expect(dom.getAttribute("role")).toBe("textbox");
    expect(dom.getAttribute("aria-multiline")).toBe("true");
    expect(dom.getAttribute("aria-label")).toBe("محرر النصوص المنسقة");
    expect(dom.getAttribute("dir")).toBe("rtl");
    expect(dom.getAttribute("lang")).toBe("ar");
    expect(dom.classList.contains("muharrir-prose")).toBe(true);
    expect(dom.classList.contains("my-class")).toBe(true);
    expect(e.dir).toBe("rtl");
    const en = createEditor({ dir: "rtl" });
    expect(en.dir).toBe("rtl");
    expect(createEditor({}).dir).toBe("ltr");
    e.destroy();
    en.destroy();
  });

  it("a per-document dir attribute overrides the base direction", () => {
    const e = createEditor({
      content: { type: "doc", attrs: { dir: "rtl" }, content: [para("x")] },
    });
    expect(e.dir).toBe("rtl");
    e.destroy();
  });

  it("placeholder: shown on the empty document only, localized, never part of the content", () => {
    const e = createEditor({});
    const host = document.createElement("div");
    e.mount(host);
    const first = host.querySelector(".ProseMirror p") as HTMLElement;
    expect(first.classList.contains("is-editor-empty")).toBe(true);
    expect(first.getAttribute("data-placeholder")).toBe("Write something…");
    e.blocks.update(e.blocks.list()[0]?.id as never, { text: "typed" });
    expect(
      (host.querySelector(".ProseMirror p") as HTMLElement).classList.contains("is-editor-empty"),
    ).toBe(false);
    expect(e.getHTML()).not.toContain("placeholder");
    const ar = createEditor({ locale: "ar", placeholder: "اكتب هنا" });
    const host2 = document.createElement("div");
    ar.mount(host2);
    expect(host2.querySelector("p")?.getAttribute("data-placeholder")).toBe("اكتب هنا");
    e.destroy();
    ar.destroy();
  });

  it("placeholder is hidden in read-only mode", () => {
    const e = createEditor({ mode: "readOnly" });
    const host = document.createElement("div");
    e.mount(host);
    expect(host.querySelector(".is-editor-empty")).toBeNull();
    e.destroy();
  });

  it("activeState reports marks, block type, heading level, lists, undo/redo and link href", () => {
    const e = createEditor({
      content: build.doc(build.h(2, build.text("Title")), build.ul([para("item")]), para("plain")),
    });
    const host = document.createElement("div");
    e.mount(host);
    e.selection.set(2, 4);
    expect(e.activeState()).toMatchObject({
      blockType: "heading",
      headingLevel: 2,
      lists: [],
      canUndo: false,
      empty: false,
    });
    e.commands.toggleBold();
    expect(e.activeState().marks).toContain("bold");
    expect(e.activeState().canUndo).toBe(true);
    expect(e.isActive("bold")).toBe(true);
    e.commands.setLink({ href: "https://a.dev" });
    expect(e.activeState().linkHref).toBe("https://a.dev");
    expect(e.getAttributes("link")["href"]).toBe("https://a.dev");
    const item = e.blocks.list({ type: "paragraph" })[0];
    e.selection.set((e.tiptap.state.doc.content.size / 2) | 0);
    void item;
    e.commands.undo();
    e.commands.undo();
    expect(e.activeState().canRedo).toBe(true);
    e.destroy();
  });

  it("focus() without an argument keeps the selection; insertLink and caret-in-link setLink behave", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({ preset: "article", content: build.doc(para("hello world")) });
    e.mount(el);
    e.selection.set(1, 6);
    e.focus();
    expect(e.selection.get()).toMatchObject({ from: 1, to: 6 });
    e.commands.setLink({ href: "https://a.dev" });
    e.selection.set(3); // caret inside the link: editing it rewrites the whole link
    e.commands.setLink({ href: "https://b.dev" });
    expect(e.getHTML()).toContain('<a href="https://b.dev"');
    expect(e.getHTML()).not.toContain("a.dev");
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    expect(e.commands.insertLink({ href: "javascript:alert(1)" })).toBe(false);
    expect(e.commands.insertLink({ href: "https://c.dev" })).toBe(true);
    expect(e.getHTML()).toContain('<a href="https://c.dev"');
    e.destroy();
    el.remove();
  });
});

describe("selection.set never lands inside a grapheme cluster (EC-INP-18)", () => {
  it("snaps carets and range edges out of surrogate pairs, ZWJ sequences and combining marks", () => {
    const e = createEditor({ content: build.doc(build.p(build.text("a👨‍👩‍👧b é مُحَمَّد"))) });
    const doc = e.tiptap.state.doc;
    const text = doc.textContent;
    const family = text.indexOf("👨") + 1; // paragraph content starts at position 1
    // Inside the ZWJ family (positions 2..9): every interior caret snaps to a boundary.
    for (let p = family + 1; p < family + 7; p++) {
      e.selection.set(p);
      const at = e.selection.get().from;
      expect([family, family + 8].includes(at), `caret ${p} -> ${at}`).toBe(true);
    }
    // A range keeps its edges but expands to whole graphemes.
    e.selection.set(family + 1, family + 3);
    expect(e.selection.get()).toMatchObject({ from: family, to: family + 8 });
    // Plain text is untouched (fast path).
    e.selection.set(1);
    expect(e.selection.get().from).toBe(1);
    e.destroy();
  });
});
