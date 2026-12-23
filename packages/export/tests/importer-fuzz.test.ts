import { build, createEditor, MuharrirError, writeZip } from "@muharrir/core";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import {
  csvToTable,
  fromDocx,
  fromXlsx,
  parseCsv,
  tableToCsv,
  tableToXlsx,
  toDocx,
} from "../src/index.ts";
import { utf8 } from "./helpers.ts";

const RUNS = Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 100);
const { doc, p, h, ul, text, marks, quote } = build;

/** Cells with the characters that break naive CSV code: separators, quotes, line breaks, edge whitespace, Unicode. */
const cell = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.constantFrom(
    "a,b",
    'say "hi"',
    "line\nbreak",
    "cr\r\nlf",
    "  padded ",
    "مرحبا",
    "😀",
    "'",
    '""',
    ";",
    "\t",
  ),
);
/** A rectangular grid with at least one non-empty cell per row (an all-empty row is indistinguishable from none in CSV). */
const grid = fc.integer({ min: 1, max: 5 }).chain((cols) =>
  fc.array(
    fc.array(cell, { minLength: cols, maxLength: cols }).filter((r) => r.some((c) => c !== "")),
    { minLength: 1, maxLength: 6 },
  ),
);

const tableOf = (rows: readonly (readonly string[])[]): ReturnType<typeof csvToTable> => ({
  type: "table",
  content: rows.map((r) => ({
    type: "tableRow",
    content: r.map((c) => ({
      type: "tableCell",
      content: [c === "" ? { type: "paragraph" } : p(text(c))],
    })),
  })),
});

describe("EC-IMP-01 · CSV importer fuzz", () => {
  it("parseCsv never throws and always returns rows of strings, whatever the input", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (src) => {
        const rows = parseCsv(src);
        expect(Array.isArray(rows)).toBe(true);
        for (const r of rows) for (const c of r) expect(typeof c).toBe("string");
      }),
      { numRuns: RUNS },
    );
  });

  it("export → parse round-trips every cell (separators, quotes, line breaks, Unicode)", () => {
    fc.assert(
      fc.property(grid, (rows) => {
        // The first line decides the separator: a multi-line first cell would make this ambiguous only for `;`/tab-heavy
        // data, so the property keeps to what RFC 4180 export promises — comma separated and quoted.
        const csv = tableToCsv(tableOf(rows), { formulaGuard: false });
        expect(parseCsv(csv)).toEqual(rows.map((r) => [...r]));
      }),
      { numRuns: RUNS },
    );
  });

  it("csvToTable always yields a rectangular table inside the limits and loads into an editor", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (src) => {
        const table = csvToTable(src, { maxRows: 20, maxCols: 5 });
        const rows = (table["content"] ?? []) as readonly { content: readonly unknown[] }[];
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.length).toBeLessThanOrEqual(20);
        const width = rows[0]?.content.length ?? 0;
        expect(width).toBeLessThanOrEqual(5);
        for (const r of rows) expect(r.content.length).toBe(width);
        const e = createEditor({ preset: "blocks", content: doc(table) });
        expect(e.getText().length).toBeGreaterThanOrEqual(0);
        e.destroy();
      }),
      { numRuns: Math.min(RUNS, 60) },
    );
  });

  it("with the formula guard, no exported cell can start a spreadsheet formula", () => {
    fc.assert(
      fc.property(grid, (rows) => {
        const parsed = parseCsv(tableToCsv(tableOf(rows)));
        for (const r of parsed)
          for (const c of r) {
            const isNumber = /^-?\d+(\.\d+)?$/.test(c);
            if (!isNumber) expect(/^[=+\-@\t\r]/.test(c)).toBe(false);
          }
      }),
      { numRuns: RUNS },
    );
  });
});

const sample = doc(
  h(1, text("Title")),
  p(
    text("plain "),
    text("bold", marks.bold()),
    text(" "),
    text("link", marks.link("https://example.com")),
  ),
  ul([p(text("one"))], [p(text("two"))]),
  quote(p(text("quoted"))),
);

describe("EC-IMP-02 · DOCX importer fuzz", () => {
  const good = toDocx(sample).bytes;
  // One editor for all cases: building one per case took 95 % of the time and let a busy machine reach the time limit.
  // `setContent` loads through the same pipeline and reports a document it refuses.
  const editor = createEditor({ preset: "blocks" });
  afterAll(() => editor.destroy());

  it("corrupted or truncated archives either import or fail with a MuharrirError, never anything else", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ at: fc.nat(good.length - 1), to: fc.nat(255) }), {
          minLength: 0,
          maxLength: 8,
        }),
        fc.option(fc.nat(good.length), { nil: undefined }),
        async (flips, cut) => {
          const bytes = good.slice(0, cut ?? good.length);
          for (const f of flips) if (f.at < bytes.length) bytes[f.at] = f.to;
          try {
            const { json } = await fromDocx(bytes);
            expect(editor.setContent(json).ok).toBe(true);
          } catch (error) {
            expect(error).toBeInstanceOf(MuharrirError);
          }
        },
      ),
      { numRuns: RUNS },
    );
  });

  // A vocabulary of WordprocessingML (and noise) assembled into random, mostly well-formed fragments.
  const run = fc.oneof(
    fc.string({ maxLength: 8 }).map((t) => `<w:r><w:t>${t.replace(/[<>&]/g, "")}</w:t></w:r>`),
    fc.constant("<w:r><w:br/></w:r>"),
    fc.constant('<w:r><w:rPr><w:b/><w:i/><w:u w:val="single"/></w:rPr><w:t>x</w:t></w:r>'),
    fc.constant('<w:hyperlink w:anchor="a"><w:r><w:t>l</w:t></w:r></w:hyperlink>'),
    fc.constant('<w:hyperlink r:id="rIdX"><w:r><w:t>l</w:t></w:r></w:hyperlink>'),
    fc.constant('<w:r><w:drawing><a:blip r:embed="missing"/></w:drawing></w:r>'),
    fc.constant(
      "<w:ins><w:r><w:t>i</w:t></w:r></w:ins><w:del><w:r><w:delText>d</w:delText></w:r></w:del>",
    ),
  );
  const para: fc.Arbitrary<string> = fc.oneof(
    fc.array(run, { maxLength: 4 }).map((rs) => `<w:p>${rs.join("")}</w:p>`),
    fc
      .tuple(fc.integer({ min: 0, max: 12 }), fc.integer({ min: 0, max: 9 }), run)
      .map(
        ([lvl, num, r]) =>
          `<w:p><w:pPr><w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${num}"/></w:numPr><w:jc w:val="both"/><w:bidi/></w:pPr>${r}</w:p>`,
      ),
    fc
      .constantFrom("Heading1", "Heading9", "Title", "Nope", "ListParagraph")
      .map((s) => `<w:p><w:pPr><w:pStyle w:val="${s}"/></w:pPr><w:r><w:t>s</w:t></w:r></w:p>`),
  );
  const cellXml = fc
    .array(para, { maxLength: 2 })
    .map(
      (ps) =>
        `<w:tc><w:tcPr><w:gridSpan w:val="3"/><w:vMerge w:val="restart"/></w:tcPr>${ps.join("")}</w:tc>`,
    );
  const table = fc
    .array(fc.array(cellXml, { maxLength: 3 }), { maxLength: 3 })
    .map((rows) => `<w:tbl>${rows.map((r) => `<w:tr>${r.join("")}</w:tr>`).join("")}</w:tbl>`);
  const body = fc.array(fc.oneof(para, table), { maxLength: 8 }).map((xs) => xs.join(""));

  it("random WordprocessingML always imports to a document the editor accepts", async () => {
    await fc.assert(
      fc.asyncProperty(body, async (xml) => {
        const bytes = writeZip([
          {
            path: "word/document.xml",
            data: utf8(
              `<w:document xmlns:w="w" xmlns:r="r" xmlns:a="a"><w:body>${xml}</w:body></w:document>`,
            ),
          },
        ]);
        try {
          const { json, report } = await fromDocx(bytes);
          expect(Array.isArray(report.losses)).toBe(true);
          expect(editor.setContent(json).ok).toBe(true);
        } catch (error) {
          expect(error).toBeInstanceOf(MuharrirError);
        }
      }),
      { numRuns: Math.min(RUNS, 80) },
    );
  });
});

describe("EC-IMP-04 · XLSX importer fuzz", () => {
  const good = tableToXlsx(
    tableOf([
      ["Name", "Qty", "Note"],
      ["Apple", "3", "a,b"],
      ["Pear", "12", "line\nbreak"],
    ]),
  );
  const bytes0 = good;

  it("regression: a damaged deflate stream fails with a MuharrirError (seed -976096811, path 20:1:18)", async () => {
    const bytes = bytes0.slice();
    bytes[2437] = 8;
    await expect(fromXlsx(bytes)).rejects.toBeInstanceOf(MuharrirError);
  });

  it("corrupted or truncated workbooks either import or fail with a MuharrirError", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ at: fc.nat(bytes0.length - 1), to: fc.nat(255) }), { maxLength: 8 }),
        fc.option(fc.nat(bytes0.length), { nil: undefined }),
        async (flips, cut) => {
          const bytes = bytes0.slice(0, cut ?? bytes0.length);
          for (const f of flips) if (f.at < bytes.length) bytes[f.at] = f.to;
          try {
            await fromXlsx(bytes);
          } catch (error) {
            expect(error).toBeInstanceOf(MuharrirError);
          }
        },
      ),
      { numRuns: RUNS },
    );
  });
});
