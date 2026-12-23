import { build, createEditor, readZip } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { toDocx } from "../src/index.ts";
import { parseXml, textOf, type XmlElement } from "../src/xml.ts";
import { PNG_1PX } from "./helpers.ts";

const { doc, p, h, ul, ol, tasks, quote, code, hr, text, marks, pageBreak, callout, mathBlock } =
  build;
const dec = new TextDecoder();

function parts(bytes: Uint8Array): Map<string, string> {
  return new Map(readZip(bytes).map((e) => [e.path, dec.decode(e.data)]));
}
const walk = (el: XmlElement, name: string, out: XmlElement[] = []): XmlElement[] => {
  if (el.name === name) out.push(el);
  for (const c of el.children) if (typeof c !== "string") walk(c, name, out);
  return out;
};

const sample = doc(
  h(1, text("Title")),
  p(
    text("Plain, "),
    text("bold", marks.bold()),
    text(" "),
    text("italic", marks.italic()),
    text(" "),
    text("link", marks.link("https://example.com/a?b=1&c=2")),
    text(" <&> text"),
  ),
  ul([p(text("one"))], [p(text("two")), ul([p(text("nested"))])]),
  ol([p(text("first"))], [p(text("second"))]),
  ol([p(text("restart"))]),
  tasks([true, text("done")], [false, text("todo")]),
  quote(p(text("quoted"))),
  code("ts", "const a = 1;\nconst b = 2;"),
  hr(),
  pageBreak(),
  p(text("فقرة عربية للتحقق من الاتجاه")),
  callout("info", p(text("callout"))),
  mathBlock("E = mc^2"),
  { type: "image", attrs: { src: PNG_1PX, alt: "pixel" } },
  {
    type: "table",
    content: [
      {
        type: "tableRow",
        content: [{ type: "tableHeader", attrs: { colspan: 2 }, content: [p(text("span"))] }],
      },
      {
        type: "tableRow",
        content: [
          { type: "tableCell", attrs: { rowspan: 2 }, content: [p(text("a"))] },
          { type: "tableCell", content: [p(text("b"))] },
        ],
      },
      { type: "tableRow", content: [{ type: "tableCell", content: [p(text("c"))] }] },
    ],
  },
);

describe("EC-DCX-01 · DOCX export", () => {
  const out = toDocx(sample, { title: "Sample", locale: "en-US" });
  const files = parts(out.bytes);
  const body = parseXml(files.get("word/document.xml") ?? "");

  it("is a well-formed OOXML package with every required part", () => {
    for (const path of [
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml",
      "word/styles.xml",
      "word/numbering.xml",
      "word/_rels/document.xml.rels",
      "word/settings.xml",
      "docProps/core.xml",
    ]) {
      expect(files.has(path), path).toBe(true);
      parseXml(files.get(path) ?? ""); // throws when not well formed
    }
    expect(files.get("[Content_Types].xml")).toContain('Extension="png"');
    expect([...files.keys()].some((k) => k.startsWith("word/media/"))).toBe(true);
  });

  it("maps structure: headings, marks, lists with numbering, quote, code, divider, page break, TOC-free", () => {
    const xml = files.get("word/document.xml") ?? "";
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("<w:i/>");
    expect(xml).toContain('<w:pStyle w:val="Quote"/>');
    expect(xml).toContain('<w:pStyle w:val="Code"/>');
    expect(xml).toContain('w:type="page"');
    expect(xml).toContain("☑ ");
    expect(xml).toContain("☐ ");
    // Two ordered lists get distinct numbering instances (the second restarts at 1).
    const ids = new Set(walk(body, "numId").map((n) => n.attrs["val"]));
    expect(ids.has("1")).toBe(true);
    expect(ids.size).toBeGreaterThanOrEqual(3);
    const numbering = files.get("word/numbering.xml") ?? "";
    expect(numbering).toContain('w:numId="3"');
    // Nested list item is one level deeper.
    expect(walk(body, "ilvl").map((n) => n.attrs["val"])).toContain("1");
  });

  it("escapes text and keeps hyperlinks as relationships", () => {
    const all = textOf(body);
    expect(all).toContain(" <&> text");
    expect(files.get("word/document.xml")).toContain("&lt;&amp;&gt;");
    const rels = files.get("word/_rels/document.xml.rels") ?? "";
    expect(rels).toContain('Target="https://example.com/a?b=1&amp;c=2"');
    expect(rels).toContain('TargetMode="External"');
  });

  it("tables: gridSpan, vMerge restart/continue, header row", () => {
    const xml = files.get("word/document.xml") ?? "";
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toContain('<w:vMerge w:val="restart"/>');
    expect(xml).toContain("<w:vMerge/>");
    expect(xml).toContain("<w:tblHeader/>");
  });

  it("Arabic paragraphs are bidi with RTL runs", () => {
    const xml = files.get("word/document.xml") ?? "";
    const para = xml.split("<w:p>").find((x) => x.includes("فقرة عربية")) ?? "";
    expect(para).toContain("<w:bidi/>");
    expect(para).toContain("<w:rtl/>");
  });

  it("reports what Word cannot hold and drops nothing silently", () => {
    const types = out.report.losses.map((l) => l.type);
    expect(types).toContain("callout");
    expect(types).toContain("mathBlock");
    expect(out.report.format).toBe("docx");
    expect(out.report.level).toBe("L2");
    // Text of every dropped-structure node is still present.
    expect(textOf(body)).toContain("callout");
    expect(textOf(body)).toContain("E = mc^2");
  });

  it("is pure: same input, same bytes", () => {
    expect(Array.from(toDocx(sample).bytes)).toEqual(Array.from(toDocx(sample).bytes));
  });
});

describe("EC-DCX-02 · DOCX export hardening", () => {
  it("never emits unsafe link schemes and strips characters XML forbids", () => {
    const hostile = doc(
      p(text("click", marks.link("javascript:alert(1)")), text(" bad\u0000char\u001f")),
    );
    const out = toDocx(hostile);
    const xml = parts(out.bytes).get("word/document.xml") ?? "";
    const rels = parts(out.bytes).get("word/_rels/document.xml.rels") ?? "";
    expect(rels).not.toContain("javascript");
    expect(xml).not.toContain("\u0000");
    parseXml(xml);
    expect(out.report.losses.some((l) => l.type === "link")).toBe(true);
  });

  it("missing images become a placeholder paragraph and a reported loss", () => {
    const out = toDocx(
      doc({ type: "image", attrs: { src: "https://cdn.example/x.png", alt: "remote" } }),
    );
    expect(parts(out.bytes).get("word/document.xml")).toContain("[image: remote]");
    expect(out.report.losses.some((l) => l.type === "image")).toBe(true);
  });

  it("an empty document is still a valid package", () => {
    const out = toDocx(doc());
    parseXml(parts(out.bytes).get("word/document.xml") ?? "");
  });

  it("the editor's own document (with ids) exports", () => {
    const editor = createEditor({ preset: "document", content: sample });
    const out = toDocx(editor.getJSON());
    expect(out.bytes.length).toBeGreaterThan(1000);
  });
});
