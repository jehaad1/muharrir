import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createContentEngine } from "../../core/src/index.ts";
import { buildDocs, searchRows } from "../src/docs-content.ts";

const root = join(import.meta.dirname, "../../..");
const engine = createContentEngine({ preset: "document" });

describe("EC-DOC-01 · the pages of the website", () => {
  const { pages, broken } = buildDocs({
    root,
    engine: { load: (c, t) => engine.load(c, t), toHTML: (j) => engine.toHTML(j as never) },
  });
  const page = (slug: string) => {
    const found = pages.find((p) => p.slug === slug);
    if (!found) throw new Error(`no page ${slug}`);
    return found;
  };

  it("renders every document through the product's own Markdown pipeline (tables, code, lists survive)", () => {
    expect(pages.length).toBeGreaterThan(40);
    expect(page("recipes/host-css").en.html).toContain("<pre");
    expect(page("reference/features").en.html).toContain("<table");
    expect(page("features").en.html).toContain("<ul");
    // Comments for tools stay out, in both languages.
    for (const p of pages) expect(`${p.en.html}${p.ar?.html}`, p.source).not.toContain("&lt;!--");
    expect(page("recipes/expo").en.html).not.toContain("host:");
  });

  it("has no broken internal links, and none that leads to a Markdown file", () => {
    expect(broken).toEqual([]);
    expect(page("start").en.html).toMatch(/href="\/docs\/[a-z-]+\/(#[^"]*)?"/);
    for (const p of pages)
      expect(`${p.en.html}${p.ar?.html ?? ""}`, p.source).not.toMatch(/href="[^":]*\.md[#"]/);
  });

  it("is CSP-safe: no scripts and no handlers in the text", () => {
    for (const p of pages) {
      expect(p.en.html, p.source).not.toMatch(/<script/i);
      expect(p.en.html, p.source).not.toMatch(/<[^>]*\son[a-z]+=/i);
    }
  });

  it("leads with the guides, and gives every heading the id GitHub gives it", () => {
    expect(pages[0]?.source).toBe("docs/guide/start.md");
    expect(new Set(pages.map((p) => p.slug)).size).toBe(pages.length);
    expect(page("start").en.html).toContain('<h2 id="your-first-editor"');
  });

  it("has every guide in Arabic, with the same demos", () => {
    const demosOf = (html = ""): string[] =>
      [...html.matchAll(/data-demo="([\w-]+)"/g)].map((m) => m[1] ?? "");
    for (const p of pages.filter((q) => /^(docs\/guide|INSTALL)/.test(q.source))) {
      expect(p.ar?.title, p.source).toMatch(/\p{Script=Arabic}/u);
      expect(demosOf(p.ar?.html), p.source).toEqual(demosOf(p.en.html));
    }
  });

  it("indexes every heading for search, with the text of the guides", () => {
    const rows = searchRows(pages, "en");
    const hit = rows.find(([href]) => href.startsWith("/docs/media/#"));
    expect(hit?.[1]).toBe(page("media").en.title);
    expect(hit?.[3].length).toBeGreaterThan(20);
    expect(rows.length).toBeGreaterThan(pages.length);
    expect(searchRows(pages, "ar").some((r) => /\p{Script=Arabic}/u.test(r[1]))).toBe(true);
  });

  it("no document lost its content in the conversion (a failed load would render an empty page)", () => {
    for (const p of pages) expect(p.en.html.length, p.source).toBeGreaterThan(200);
  });
});

describe("EC-REC-01 · recipes cannot drift", () => {
  it("the workspace recipe embeds the example file verbatim and the file stays within 150 lines", () => {
    const file = readFileSync(join(root, "apps/playground/src/workspace.tsx"), "utf8");
    const recipe = readFileSync(join(root, "docs/recipes/workspace.md"), "utf8");
    expect(file.trimEnd().split("\n").length).toBeLessThanOrEqual(150);
    expect(recipe).toContain(file.trimEnd());
  });
});
