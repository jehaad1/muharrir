// @vitest-environment jsdom
import { backspace, caretIn, outline, type as typeText, where } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[], preset: "blocks" | "document" = "blocks"): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset, content: build.doc(...blocks) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

describe("typed triggers (docs/internals/behaviors.md §4.11)", () => {
  it("'/' at block start or after whitespace opens a trigger; the query follows the caret", () => {
    const e = mk([build.p()]);
    e.selection.set(1);
    typeText(e, "/he");
    expect(e.trigger.current()).toMatchObject({ trigger: "/", query: "he", from: 1, to: 4 });
    typeText(e, "ad");
    expect(e.trigger.current()?.query).toBe("head");
    const w = mk([build.p(T("a "))]);
    caretIn(w, "a ");
    typeText(w, "/");
    expect(w.trigger.current()).not.toBeNull();
  });
  it("EC-INP-20 never opens mid-word, in code, or inside a link", () => {
    const word = mk([build.p(T("a"))]);
    caretIn(word, "a");
    typeText(word, "/b");
    expect(word.trigger.current()).toBeNull();
    const code = mk([build.code(null, "")]);
    code.selection.set(1);
    typeText(code, "/");
    expect(code.trigger.current()).toBeNull();
    const link = mk([
      build.p(build.text("ab", build.mark("link", { href: "https://x.dev", title: null }))),
    ]);
    caretIn(link, "a");
    typeText(link, " /");
    expect(link.trigger.current()).toBeNull();
  });
  it("closes when the trigger character is deleted, the caret leaves, or close() is called (text stays)", () => {
    const e = mk([build.p(), build.p(T("other"))]);
    e.selection.set(1);
    typeText(e, "/x");
    backspace(e);
    backspace(e);
    expect(e.trigger.current()).toBeNull();
    typeText(e, "/y");
    caretIn(e, "other");
    expect(e.trigger.current()).toBeNull();
    e.selection.set(1);
    typeText(e, " /z");
    e.trigger.close();
    expect(e.trigger.current()).toBeNull();
    expect(e.getText()).toContain("/z");
  });
  it("consume() deletes '/query' in one transaction and returns it", () => {
    const e = mk([build.p(T("keep "))]);
    caretIn(e, "keep ");
    typeText(e, "/head");
    const info = e.trigger.consume();
    expect(info).toMatchObject({ trigger: "/", query: "head" });
    expect(e.getText()).toBe("keep ");
    expect(e.trigger.current()).toBeNull();
  });
});

describe("insertBlock", () => {
  it("replaces the empty paragraph at the caret and puts the caret inside the new block", () => {
    const e = mk([build.p(T("a")), build.p()]);
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    expect(e.commands.insertBlock("callout", { variant: "tip" })).toBe(true);
    expect(outline(e)).toBe('doc[p"a" callout[p""]]');
    expect(where(e)).toBe("|");
  });
  it("inserts after a non-empty block; atoms get a trailing paragraph and the caret moves into it", () => {
    const e = mk([build.p(T("text"))]);
    caretIn(e, "text");
    e.commands.insertBlock("divider");
    expect(outline(e)).toBe('doc[p"text" hr p""]');
    expect(where(e)).toBe("|");
  });
  it("fills required content (toggle, columns) and rejects unknown/inline types", () => {
    const e = mk([build.p()]);
    e.selection.set(1);
    e.commands.insertBlock("columns");
    expect(outline(e)).toContain("column");
    expect(() => e.tiptap.state.doc.check()).not.toThrow();
    expect(e.commands.insertBlock("nope")).toBe(false);
    expect(e.commands.insertBlock("text")).toBe(false);
  });
  it("climbs out of a container that cannot hold the block", () => {
    const e = mk([build.ul([build.p(T("item"))])]);
    caretIn(e, "item");
    e.commands.insertBlock("divider");
    expect(outline(e)).toBe('doc[ul[li[p"item"]] hr p""]');
  });
});

describe("generated table of contents", () => {
  it("static HTML lists the headings (nested, with anchors) and re-parses to the same document", () => {
    const engine = createContentEngine({ preset: "blocks" });
    const json = engine.load(
      build.doc(
        build.toc(),
        build.h(1, T("One")),
        build.h(2, T("Two & <b>")),
        build.h(1, T("Three")),
      ),
    ).json;
    const html = engine.toHTML(json);
    expect(html).toMatch(
      /<nav[^>]*class="muharrir-toc"[^>]*><ol><li><a href="#[A-Za-z0-9]+">One<\/a><ol><li><a href="#[A-Za-z0-9]+">Two &amp; &lt;b&gt;<\/a>/,
    );
    expect(html).toMatch(/<h1[^>]* id="[A-Za-z0-9]+"/);
    const back = engine.load(html, "html").json;
    expect(JSON.stringify(back)).toContain('"type":"toc"');
  });
  it("respects minLevel/maxLevel", () => {
    const engine = createContentEngine({ preset: "blocks" });
    const json = engine.load(
      build.doc(
        build.node("toc", { minLevel: 2, maxLevel: 2 }),
        build.h(1, T("A")),
        build.h(2, T("B")),
        build.h(3, T("C")),
      ),
    ).json;
    const html = engine.toHTML(json);
    expect(html).toContain(">B</a>");
    expect(html).not.toContain(">A</a>");
    expect(html).not.toContain(">C</a>");
  });
  it("the live view repaints when headings change", () => {
    const e = mk([build.toc(), build.h(1, T("First"))]);
    const nav = (): HTMLElement => document.body.querySelector("nav.muharrir-toc") as HTMLElement;
    expect(nav().textContent).toBe("First");
    caretIn(e, "First");
    typeText(e, "!");
    expect(nav().textContent).toBe("First!");
    e.commands.insertBlock("heading", { level: 2 });
    expect(nav().textContent).toContain("First!");
  });
});

describe("toggle editing view", () => {
  it("renders a chevron; open state is per viewer (decoration), toggled by the command and by the chevron", () => {
    const e = mk([build.toggle([T("Summary")], build.p(T("hidden")))]);
    const toggle = (): HTMLElement =>
      document.body.querySelector(".muharrir-toggle") as HTMLElement;
    const chevron = (): HTMLButtonElement =>
      toggle().querySelector(".muharrir-toggle__chevron") as HTMLButtonElement;
    expect(toggle().hasAttribute("data-open")).toBe(false);
    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    chevron().click();
    expect(toggle().hasAttribute("data-open")).toBe(true);
    expect(chevron().getAttribute("aria-expanded")).toBe("true");
    expect(chevron().getAttribute("aria-label")).toBe("Collapse");
    e.commands.toggleOpen(1);
    expect(toggle().hasAttribute("data-open")).toBe(false);
    expect(e.getHTML()).toContain("<details");
  });
  it("insertToggle turns the current block into an open toggle with the caret in its body", () => {
    const e = mk([build.p(T("Title"))]);
    caretIn(e, "Title");
    e.commands.insertToggle();
    expect(outline(e)).toBe('doc[toggle[summary"Title" body[p""]]]');
    expect(
      (document.body.querySelector(".muharrir-toggle") as HTMLElement).hasAttribute("data-open"),
    ).toBe(true);
  });
});

describe("search highlights", () => {
  it("decorates matches and the current match; cleared with the query", () => {
    const e = mk([build.p(T("one two one")), build.p(T("one"))]);
    e.search.setQuery({ term: "one" });
    const marks = (): number => document.querySelectorAll(".muharrir-search-match").length;
    expect(marks()).toBe(3);
    expect(document.querySelectorAll(".muharrir-search-current")).toHaveLength(1);
    e.search.next();
    expect(document.querySelectorAll(".muharrir-search-current")).toHaveLength(1);
    e.search.clear();
    expect(marks()).toBe(0);
  });
});
