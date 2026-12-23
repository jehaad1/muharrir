// @vitest-environment jsdom
import { HOSTILE_DOCS } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { createContentEngine, createEditor, isAllowedUrl } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });

describe("EC-SEC hostile content (never throws, never stores executable content)", () => {
  for (const { name, doc } of HOSTILE_DOCS) {
    it(`normalizes "${name}" into a valid document without throwing`, () => {
      const r = engine.normalize(doc);
      expect(() => engine.node(r.json).check()).not.toThrow();
      expect(JSON.stringify(r.json)).not.toMatch(/javascript:|data:text|<script/i);
      const editor = createEditor({ content: doc as never });
      expect(editor.diagnostics.diagnose().ok).toBe(true);
      editor.destroy();
    });
  }

  it("EC-SEC-01 URL policy: scheme smuggling variants are rejected", () => {
    const bad = [
      "javascript:alert(1)",
      "  javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "\u0001javascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "//evil.example.com/x",
      "file:///etc/passwd",
      "blob:https://x/uuid",
      "​javascript:alert(1)",
    ];
    for (const url of bad) expect(isAllowedUrl(url), url).toBe(false);
    const good = [
      "https://a.dev/x?y=1#z",
      "http://a.dev",
      "mailto:a@b.co",
      "tel:+123456",
      "/relative/path",
      "#anchor",
      "../up",
      "?q=1",
    ];
    for (const url of good) expect(isAllowedUrl(url), url).toBe(true);
    expect(isAllowedUrl("data:image/png;base64,iVBOR", { allowDataImages: true })).toBe(true);
    expect(isAllowedUrl("data:image/svg+xml;base64,PHN2Zz4=", { allowDataImages: true })).toBe(
      false,
    );
  });

  it("EC-SEC-01b entity-encoded scheme text is data, and the serializer never decodes entities", () => {
    const j = engine.load({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "x",
              marks: [
                { type: "link", attrs: { href: "https://a.dev/?q=1&b=jav&#x09;ascript:alert(1)" } },
              ],
            },
          ],
        },
      ],
    }).json;
    const html = engine.toHTML(j);
    expect(html).toContain("&amp;#x09;");
    expect(html).not.toContain("&#x09;ascript");
  });

  it("EC-SEC-02 pasted HTML: scripts, handlers, javascript links, styles and unknown tags are neutralised", () => {
    const html =
      '<p onclick="x()">hi <a href="javascript:alert(1)">bad</a> <a href="https://ok.dev" onmouseover="y()">ok</a></p>' +
      '<script>alert(1)</script><iframe src="https://evil"></iframe><img src=x onerror=alert(1)><style>p{display:none}</style>' +
      '<svg onload="z()"><circle/></svg><p style="position:fixed;top:0">fixed</p>';
    const out = engine.load(html, "html");
    const rendered = engine.toHTML(out.json);
    expect(rendered).not.toMatch(
      /onclick|onerror|onload|onmouseover|javascript:|<script|<iframe|<svg|<style|position:fixed/i,
    );
    expect(rendered).toContain("https://ok.dev");
    expect(rendered).toContain("hi");
    expect(rendered).toContain("fixed");
  });

  it("EC-SEC-03 DoS limits: a nested bomb and a block flood are truncated with issues, not hung", () => {
    let nest: Record<string, unknown> = {
      type: "paragraph",
      content: [{ type: "text", text: "deep" }],
    };
    for (let i = 0; i < 500; i++) nest = { type: "blockquote", content: [nest] };
    const small = createContentEngine({
      preset: "blocks",
      limits: { maxDepth: 10, maxBlocks: 100 },
    });
    const t0 = performance.now();
    const deep = small.normalize({ type: "doc", content: [nest] });
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(deep.issues.map((i) => i.code)).toContain("max-depth");
    expect(deep.truncated).toBe(true);
    const flood = small.normalize({
      type: "doc",
      content: Array.from({ length: 5000 }, () => ({ type: "paragraph" })),
    });
    expect(flood.issues.map((i) => i.code)).toContain("max-blocks");
    expect((flood.json["content"] as unknown[]).length).toBeLessThanOrEqual(100);
  });

  it("EC-SEC-04 bidi/control characters survive as data and never break structure", () => {
    const text = "a‮b‪c‏d\u0000e﻿";
    const e = createEditor({
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
    });
    expect(e.getText()).toContain("a");
    expect(e.diagnostics.diagnose().ok).toBe(true);
    e.destroy();
  });

  it("EC-SEC-05 markdown import: raw HTML and javascript: links do not become live content", () => {
    const out = engine.load(
      "[x](javascript:alert(1)) <script>alert(1)</script> <img src=x onerror=alert(1)> **ok**",
      "markdown",
    );
    const html = engine.toHTML(out.json);
    expect(html).not.toMatch(/javascript:|<script|onerror|<img/i);
    expect(html).toContain("ok");
  });

  it("untrusted JSON strings that are not JSON throw a typed error", () => {
    expect(() => engine.load("{not json", "json")).toThrow(/valid JSON/);
  });
});
