import { build, createEditor, type JSONObject, readZip, writeZip } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { fromDocx, toDocx } from "../src/index.ts";
import { deflateZip, PNG_1PX, utf8 } from "./helpers.ts";

const { doc, p, h, ul, ol, tasks, quote, code, text, marks, pageBreak } = build;

/** A tolerant structural view: type + text + salient attrs, ignoring ids and defaults. */
function outline(n: unknown): unknown {
  if (typeof n !== "object" || n === null) return n;
  const o = n as {
    type?: string;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: { type: string }[];
    content?: unknown[];
  };
  if (o.type === "text") return { t: o.text, m: (o.marks ?? []).map((m) => m.type).sort() };
  const keep: Record<string, unknown> = {};
  for (const k of ["level", "colspan", "rowspan", "checked", "dir", "textAlign", "start"]) {
    if (o.attrs?.[k] !== undefined && o.attrs[k] !== null) keep[k] = o.attrs[k];
  }
  return {
    type: o.type,
    ...(Object.keys(keep).length ? { a: keep } : {}),
    ...(o.content ? { c: o.content.map(outline) } : {}),
  };
}

const sample: JSONObject = doc(
  h(1, text("Title")),
  p(
    text("Plain "),
    text("bold", marks.bold()),
    text(" "),
    text("em", marks.italic()),
    text(" "),
    text("both", marks.bold(), marks.italic()),
    text(" "),
    text("link", marks.link("https://example.com")),
  ),
  ul([p(text("one"))], [p(text("two")), ul([p(text("nested"))])]),
  ol([p(text("first"))], [p(text("second"))]),
  tasks([true, text("done")], [false, text("todo")]),
  quote(p(text("quoted"))),
  code(null, "const a = 1;\nconst b = 2;"),
  pageBreak(),
  {
    type: "paragraph",
    attrs: { textAlign: "center" },
    content: [{ type: "text", text: "centered" }],
  },
  { type: "paragraph", attrs: { dir: "rtl" }, content: [{ type: "text", text: "مرحبا بالعالم" }] },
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

describe("EC-LSS-16 · DOCX round trip within the documented profile", () => {
  it("export → import keeps headings, marks, links, nested/ordered/task lists, quote, code, tables with spans, alignment and direction", async () => {
    const { bytes } = toDocx(sample);
    const back = await fromDocx(bytes);
    expect(outline(back.json)).toEqual(outline(sample));
    // Link targets survive.
    expect(JSON.stringify(back.json)).toContain("https://example.com");
  });

  it("the imported document loads into the editor without issues (schema acceptance)", async () => {
    const { json } = await fromDocx(toDocx(sample).bytes);
    const editor = createEditor({ preset: "document", content: json });
    const issues = editor.setContent(json);
    expect(issues.ok).toBe(true);
    expect(editor.getText()).toContain("quoted");
  });

  it("images travel as assets (placeholder src) or as data URIs on request", async () => {
    const withImage = doc(p(text("before")), {
      type: "image",
      attrs: { src: PNG_1PX, alt: "pixel" },
    });
    const { bytes } = toDocx(withImage);
    const asAsset = await fromDocx(bytes);
    expect(asAsset.assets).toHaveLength(1);
    expect(asAsset.assets[0]?.mime).toBe("image/png");
    expect(JSON.stringify(asAsset.json)).toContain(asAsset.assets[0]?.src ?? "missing");
    const inline = await fromDocx(bytes, { images: "data-uri" });
    expect(inline.assets).toHaveLength(0);
    expect(JSON.stringify(inline.json)).toContain("data:image/png;base64,");
  });

  it("reads a deflate-compressed package (what Word writes), with tracked changes, fields and content controls", async () => {
    const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:sdt><w:sdtContent><w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Controlled</w:t></w:r></w:p></w:sdtContent></w:sdt>
      <w:p><w:ins><w:r><w:t>inserted </w:t></w:r></w:ins><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del><w:r><w:t>kept</w:t></w:r></w:p>
      <w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
      <w:p><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr><w:r><w:t>نص</w:t></w:r></w:p>
    </w:body></w:document>`;
    const styles = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`;
    const bytes = await deflateZip([
      { path: "word/document.xml", data: utf8(xml) },
      { path: "word/styles.xml", data: utf8(styles) },
    ]);
    const { json } = await fromDocx(bytes);
    const o = JSON.stringify(outline(json));
    expect(o).toContain('"level":2');
    expect(o).toContain("inserted kept");
    expect(o).not.toContain("deleted");
    expect(o).toContain('"dir":"rtl"');
    expect(o).toContain('"textAlign":"end"');
  });

  it("reports what a Word document has that the model cannot hold", async () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:t>red</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p><w:p><w:r><w:commentReference w:id="1"/></w:r></w:p></w:body></w:document>`;
    const bytes = writeZip([
      { path: "word/document.xml", data: utf8(xml) },
      { path: "word/header1.xml", data: utf8("<w:hdr xmlns:w='x'/>") },
    ]);
    const { report } = await fromDocx(bytes);
    const types = report.losses.map((l) => l.type);
    expect(types).toEqual(
      expect.arrayContaining(["textColor", "footnote", "comment", "headerFooter"]),
    );
  });
});

describe("EC-DCX-03 · DOCX import hostile input", () => {
  const wrap = (body: string, extra: Record<string, string> = {}): Uint8Array =>
    writeZip([
      {
        path: "word/document.xml",
        data: utf8(`<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`),
      },
      ...Object.entries(extra).map(([path, data]) => ({ path, data: utf8(data) })),
    ]);

  it("refuses DOCTYPE / entity declarations and unbalanced XML", async () => {
    await expect(
      fromDocx(
        writeZip([
          {
            path: "word/document.xml",
            data: utf8('<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document xmlns:w="w"/>'),
          },
        ]),
      ),
    ).rejects.toMatchObject({ code: "E_SCHEMA" });
    await expect(fromDocx(wrap("<w:p>"))).rejects.toMatchObject({ code: "E_SCHEMA" });
  });

  it("bounds nesting depth and inflated size (zip bomb)", async () => {
    await expect(fromDocx(wrap("<w:p>".repeat(500) + "</w:p>".repeat(500)))).rejects.toMatchObject({
      code: "E_LIMIT",
    });
    const bomb = await deflateZip([
      { path: "word/document.xml", data: new Uint8Array(8 * 1024 * 1024).fill(32) },
    ]);
    await expect(
      fromDocx(bomb, {
        limits: { maxEntries: 10, maxEntryBytes: 1024 * 1024, maxTotalBytes: 2 * 1024 * 1024 },
      }),
    ).rejects.toMatchObject({ code: "E_LIMIT" });
  });

  it("rejects path traversal, a missing main part and a corrupt CRC", async () => {
    const evil = writeZip([{ path: "../evil.xml", data: utf8("x") }]);
    await expect(fromDocx(evil)).rejects.toMatchObject({ code: "E_SCHEMA" });
    await expect(
      fromDocx(writeZip([{ path: "other.xml", data: utf8("<a/>") }])),
    ).rejects.toMatchObject({ code: "E_SCHEMA" });
    const ok = wrap("<w:p><w:r><w:t>x</w:t></w:r></w:p>");
    const bad = ok.slice();
    bad[new TextDecoder().decode(bad).indexOf("x</w:t>")] = 121; // flip a payload byte (x → y)
    await expect(fromDocx(bad)).rejects.toBeDefined();
    expect(() => readZip(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it("drops javascript: and other unsafe link targets (reported), keeps http(s)/mailto/tel", async () => {
    const rels = `<Relationships><Relationship Id="a" Type="x/hyperlink" Target="javascript:alert(1)" TargetMode="External"/><Relationship Id="b" Type="x/hyperlink" Target="https://ok.example/" TargetMode="External"/><Relationship Id="c" Type="x/hyperlink" Target="data:text/html,x" TargetMode="External"/></Relationships>`;
    const body = `<w:p><w:hyperlink r:id="a"><w:r><w:t>bad</w:t></w:r></w:hyperlink><w:hyperlink r:id="b"><w:r><w:t>good</w:t></w:r></w:hyperlink><w:hyperlink r:id="c"><w:r><w:t>data</w:t></w:r></w:hyperlink></w:p>`;
    const { json, report } = await fromDocx(wrap(body, { "word/_rels/document.xml.rels": rels }));
    const flat = JSON.stringify(json);
    expect(flat).not.toContain("javascript");
    expect(flat).not.toContain("data:text/html");
    expect(flat).toContain("https://ok.example/");
    expect(report.losses.some((l) => l.type === "link")).toBe(true);
  });

  it("a garbage list/numbering reference degrades to paragraphs instead of throwing", async () => {
    const body = `<w:p><w:pPr><w:numPr><w:ilvl w:val="99"/><w:numId w:val="404"/></w:numPr></w:pPr><w:r><w:t>orphan</w:t></w:r></w:p>`;
    const { json } = await fromDocx(wrap(body));
    expect(JSON.stringify(json)).toContain("orphan");
  });
});
