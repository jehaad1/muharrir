// @vitest-environment jsdom
import { press, type as typeText } from "@muharrir/testing";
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
function mk(preset: "inline" | "chat" | "blocks", content?: JSONObject): MuharrirEditor {
  const e = createEditor({ preset, ...(content ? { content } : {}) });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const topLevel = (e: MuharrirEditor): number => e.tiptap.state.doc.childCount;

describe("EC-CHT-17 · inline profile has single-line semantics", () => {
  it("Enter never creates a block, and neither does Shift+Enter", () => {
    const e = mk("inline", build.doc(build.p(T("one line"))));
    e.selection.set(4);
    press(e, "Enter");
    press(e, "Enter", { shift: true });
    expect(topLevel(e)).toBe(1);
    expect(e.getText()).toBe("one line");
  });

  it("pasting several paragraphs, a list and a heading keeps one block with the text flattened to one line", () => {
    const e = mk("inline", build.doc(build.p(T("a"))));
    e.selection.set(2);
    e.clipboard.paste({
      html: "<h1>Title</h1><p>first</p><ul><li>item</li></ul><p>second</p>",
      text: "Title\nfirst\nitem\nsecond",
    });
    expect(topLevel(e)).toBe(1);
    expect(e.getText()).not.toMatch(/\n/);
    for (const word of ["Title", "first", "item", "second"]) expect(e.getText()).toContain(word);
    expect(e.blocks.list().every((b) => b.type === "paragraph")).toBe(true);
  });

  it("plain-text paste with newlines and CRLF is flattened, not split", () => {
    const e = mk("inline", build.doc(build.p()));
    e.selection.set(1);
    e.clipboard.paste({ text: "line one\r\nline two\nline three" });
    expect(topLevel(e)).toBe(1);
    expect(e.getText()).not.toMatch(/[\r\n]/);
    expect(e.getText()).toContain("line one");
    expect(e.getText()).toContain("line three");
  });

  it("inline marks and links survive the flattening; blocks are joined by single spaces, nothing is lost", () => {
    const e = mk("inline", build.doc(build.p()));
    e.selection.set(1);
    e.clipboard.paste({
      html: '<p><strong>bold</strong> one</p><p>two <a href="https://example.com/">link</a></p><p>three</p>',
    });
    expect(topLevel(e)).toBe(1);
    expect(e.getText()).toBe("bold one two link three");
    const html = e.getHTML();
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('href="https://example.com/"');
  });

  it("Markdown paste with several blocks is flattened too, without losing text", () => {
    const e = mk("inline", build.doc(build.p()));
    e.selection.set(1);
    e.clipboard.paste({ text: "# Heading\n\nfirst paragraph\n\n- list item", html: "" });
    expect(topLevel(e)).toBe(1);
    for (const word of ["Heading", "first paragraph", "list item"])
      expect(e.getText()).toContain(word);
  });

  it("loading multi-block content, or markdown/text with newlines, yields a single block", () => {
    const engine = createContentEngine({ preset: "inline" });
    const loaded = engine.load({
      type: "doc",
      content: [
        { type: "paragraph", content: [T("one")] },
        { type: "paragraph", content: [T("two")] },
        { type: "heading", attrs: { level: 2 }, content: [T("three")] },
      ],
    });
    expect(loaded.json["content"]).toHaveLength(1);
    const e = mk("inline");
    e.setContent("first\n\nsecond", { contentType: "markdown" });
    expect(topLevel(e)).toBe(1);
  });

  it("typing text and a slash creates no block constructs (no block-level input rules)", () => {
    const e = mk("inline", build.doc(build.p()));
    e.selection.set(1);
    typeText(e, "# not a heading");
    typeText(e, "\n- not a list");
    expect(topLevel(e)).toBe(1);
    expect(e.blocks.list().every((b) => b.type === "paragraph")).toBe(true);
  });
});

describe("EC-CHT-18 · switching profile (chat → blocks) on stored content", () => {
  const stored = build.doc(
    build.p(T("hello "), { type: "text", text: "bold", marks: [{ type: "bold" }] }),
    build.p(T("second paragraph")),
    {
      type: "codeBlock",
      attrs: { language: "ts" },
      content: [T("const a = 1;")],
    },
  );

  it("the same JSON loads unchanged in both profiles: no migration, no loss, same canonical output", () => {
    const chat = createContentEngine({ preset: "chat" });
    const blocks = createContentEngine({ preset: "blocks" });
    const inChat = chat.load(stored);
    const inBlocks = blocks.load(inChat.json);
    expect(inChat.issues).toEqual([]);
    expect(inBlocks.issues).toEqual([]);
    // Upgrading the profile changes nothing about the stored document (ids included).
    expect(JSON.stringify(inBlocks.json)).toBe(JSON.stringify(inChat.json));
  });

  it("a live editor can be recreated under the richer profile from what the chat editor saved", () => {
    const chat = mk("chat", stored);
    const saved = chat.getJSON({ compact: false });
    const blocks = mk("blocks", saved);
    expect(JSON.stringify(blocks.getJSON({ compact: false }))).toBe(JSON.stringify(saved));
    expect(blocks.features.has("table")).toBe(true); // features simply enabled
    expect(chat.features.has("table")).toBe(false);
  });
});
