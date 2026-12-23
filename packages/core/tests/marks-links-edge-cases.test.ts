// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { createContentEngine, createEditor } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const doc = (...blocks: JSONObject[]): JSONObject => ({ type: "doc", content: blocks });
const p = (...content: JSONObject[]): JSONObject => ({ type: "paragraph", content });
const t = (text: string, ...marks: JSONObject[]): JSONObject => ({
  type: "text",
  text,
  ...(marks.length > 0 ? { marks } : {}),
});
const link = (href: string): JSONObject => ({ type: "link", attrs: { href } });

describe("EC-MRK-01 · toggling a mark on a collapsed selection", () => {
  it("applies to the next typed text and is dropped when the selection moves", () => {
    const e = createEditor({ content: doc(p(t("hello world"))) });
    e.selection.set(6, 6);
    expect(e.commands.toggleBold()).toBe(true);
    e.commands.insertText("X");
    expect(e.getHTML()).toContain("<strong>X</strong>");
    e.selection.set(3, 3);
    e.commands.toggleBold();
    e.selection.set(9, 9); // moving away clears the stored mark
    e.commands.insertText("Y");
    expect(e.getHTML()).not.toContain("<strong>Y");
    e.destroy();
  });
});

describe("EC-MRK-02 · toggle on a mixed range", () => {
  it("makes everything bold if any part is not, then removes it when all is bold", () => {
    const e = createEditor({ content: doc(p(t("ab", { type: "bold" }), t("cd"))) });
    e.selection.set(1, 5);
    e.commands.toggleBold();
    expect(e.getHTML()).toContain("<strong>abcd</strong>");
    e.commands.toggleBold();
    expect(e.getHTML()).not.toContain("<strong>");
    e.destroy();
  });
});

describe("EC-MRK-08 · marks over atoms and across blocks", () => {
  it("never produce a schema violation and leave atoms intact", () => {
    const mention = { type: "mention", attrs: { id: "u1", label: "Ada" } } satisfies JSONObject;
    const e = createEditor({
      content: doc(p(t("one "), mention, t(" two")), p(t("three"))),
    });
    e.selection.set(1, e.getText().length + 4); // from the first block into the second
    for (const toggle of ["toggleBold", "toggleItalic", "toggleCode", "toggleHighlight"] as const) {
      e.commands[toggle]();
    }
    const json = e.getJSON();
    expect(engine.load(json).issues.filter((i) => i.severity !== "info")).toEqual([]);
    expect(JSON.stringify(json)).toContain('"mention"');
    e.destroy();
  });
});

describe("EC-MRK-09 · highlight over a link and over code", () => {
  it("is allowed and the link/code survive", () => {
    const e = createEditor({
      content: doc(
        p(
          t("see "),
          t("docs", link("https://example.com")),
          t(" and "),
          t("fn()", { type: "code" }),
        ),
      ),
    });
    e.selection.set(1, 17);
    expect(e.commands.toggleHighlight()).toBe(true);
    const html = e.getHTML();
    expect(html).toContain("<mark");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("<code");
    e.destroy();
  });
});

describe("EC-LNK-02 · script URLs are rejected at every entry point", () => {
  const hostile = [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "  javascript:alert(1)",
    "java\nscript:alert(1)",
    "java\tscript:alert(1)",
    "\u0000javascript:alert(1)",
    "jav&#x09;ascript:alert(1)",
    "javascript&colon;alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
  ];

  it("setLink refuses them", () => {
    const e = createEditor({ content: doc(p(t("click"))) });
    e.selection.set(1, 6);
    for (const href of hostile) expect(e.commands.setLink({ href })).toBe(false);
    expect(e.getHTML()).not.toContain("<a");
    e.destroy();
  });

  it("load() drops the mark and keeps the text", () => {
    for (const href of hostile) {
      const json = engine.load(doc(p(t("click", link(href))))).json;
      expect(JSON.stringify(json)).not.toMatch(/script|data:/i);
      expect(JSON.stringify(json)).toContain("click");
    }
  });

  it("HTML import and rendering never emit an executable href", () => {
    for (const href of hostile) {
      const json = engine.load(
        `<p><a href="${href.replaceAll('"', "&quot;")}">x</a></p>`,
        "html",
      ).json;
      expect(engine.toHTML(json)).not.toMatch(/href="\s*(java|vb|data)/i);
    }
  });
});

describe("EC-LNK-04 · rel and target policy", () => {
  it("external links always carry noopener noreferrer; mailto/tel/relative never open a new tab", () => {
    const e = createEditor({
      content: doc(
        p(
          t("a", link("https://example.com")),
          t("b", link("mailto:x@example.com")),
          t("c", link("tel:+123456")),
          t("d", link("/relative")),
        ),
      ),
    });
    const html = e.getHTML();
    const anchors = html.match(/<a [^>]*>/g) ?? [];
    expect(anchors).toHaveLength(4);
    for (const a of anchors) expect(a).toMatch(/rel="[^"]*noopener noreferrer/);
    expect(anchors.filter((a) => a.includes('target="_blank"'))).toHaveLength(1);
    expect(anchors[0]).toContain('target="_blank"');
    e.destroy();
  });
});

describe("EC-LNK-06 · editing a link with a collapsed caret inside it", () => {
  it("rewrites the whole link range", () => {
    const e = createEditor({
      content: doc(p(t("go "), t("link text", link("https://a.example")), t(" end"))),
    });
    e.selection.set(7, 7);
    expect(e.commands.setLink({ href: "https://b.example" })).toBe(true);
    const html = e.getHTML();
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="https://b.example"');
    expect(html).toContain(">link text</a>");
    e.destroy();
  });
});

describe("EC-LNK-07 · removing a link from part of it", () => {
  it("splits it into two links with the same attributes", () => {
    const e = createEditor({
      content: doc(p(t("go "), t("link text", link("https://a.example")), t(" end"))),
    });
    e.selection.set(6, 9); // "k t" — the middle
    expect(e.commands.unsetLink()).toBe(true);
    const html = e.getHTML();
    expect(html.match(/<a /g)).toHaveLength(2);
    expect((html.match(/href="https:\/\/a\.example"/g) ?? []).length).toBe(2);
    expect(e.getText()).toContain("link text");
    e.destroy();
  });
});

describe("EC-LNK-11 · link combined with other marks", () => {
  const combos: JSONObject[][] = [
    [{ type: "bold" }],
    [{ type: "bold" }, { type: "italic" }],
    [{ type: "highlight" }],
    [{ type: "strike" }, { type: "underline" }],
    [{ type: "code" }],
  ];

  it("mark order is stable: parse(render(d)) renders identically", () => {
    for (const marks of combos) {
      const json = engine.load(doc(p(t("x", link("https://example.com"), ...marks)))).json;
      const html = engine.toHTML(json);
      const again = engine.toHTML(engine.load(html, "html").json);
      expect(again).toBe(html);
    }
  });

  it("Markdown nests the link around/inside the emphasis without losing either", () => {
    const json = engine.load(doc(p(t("x", link("https://example.com"), { type: "bold" })))).json;
    const md = engine.toMarkdown(json).output;
    expect(md).toContain("https://example.com");
    expect(md).toContain("**");
    const back = engine.load(md, "markdown").json;
    expect(JSON.stringify(back)).toContain('"bold"');
    expect(JSON.stringify(back)).toContain("https://example.com");
  });
});

describe("EC-LNK-02 · character-reference decoding does not break legitimate URLs", () => {
  it("keeps ordinary query strings and entities that do not change the scheme", async () => {
    const { isAllowedUrl } = await import("../src/schema/url-policy.ts");
    for (const ok of [
      "https://example.com/?a=1&b=2",
      "/path?x=1&y=2#frag",
      "https://example.com/?q=caf%C3%A9&amp;lang=en",
      "mailto:a@example.com?subject=a&body=b",
    ])
      expect(isAllowedUrl(ok), ok).toBe(true);
    for (const bad of [
      "&#106;avascript:alert(1)",
      "&#x6A;avascript:alert(1)",
      "javascript&colon;1",
    ])
      expect(isAllowedUrl(bad), bad).toBe(false);
  });
});
