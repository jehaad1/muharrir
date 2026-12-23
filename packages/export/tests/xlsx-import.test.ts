import { type JSONObject, writeZip } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { fromXlsx, isDateFormat, serialToIso, tableRows, tableToXlsx } from "../src/index.ts";
import { deflateZip } from "./helpers.ts";

const enc = new TextEncoder();
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

interface Book {
  readonly sheets: readonly { name: string; xml: string; state?: string; target?: string }[];
  readonly shared?: string[];
  readonly styles?: string;
  readonly workbookPr?: string;
}

const files = (b: Book): { path: string; data: Uint8Array }[] => {
  const f = (path: string, text: string) => ({ path, data: enc.encode(text) });
  return [
    f(
      "xl/workbook.xml",
      `${head}<workbook ${NS} ${R}>${b.workbookPr ?? ""}<sheets>${b.sheets
        .map(
          (s, i) =>
            `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"${s.state ? ` state="${s.state}"` : ""}/>`,
        )
        .join("")}</sheets></workbook>`,
    ),
    f(
      "xl/_rels/workbook.xml.rels",
      `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${b.sheets
        .map(
          (s, i) =>
            `<Relationship Id="rId${i + 1}" Target="${s.target ?? `worksheets/sheet${i + 1}.xml`}"/>`,
        )
        .join("")}</Relationships>`,
    ),
    ...b.sheets.map((s, i) =>
      f(`xl/worksheets/sheet${i + 1}.xml`, `${head}<worksheet ${NS}>${s.xml}</worksheet>`),
    ),
    ...(b.shared
      ? [f("xl/sharedStrings.xml", `${head}<sst ${NS}>${b.shared.join("")}</sst>`)]
      : []),
    ...(b.styles ? [f("xl/styles.xml", `${head}<styleSheet ${NS}>${b.styles}</styleSheet>`)] : []),
  ];
};
const zip = (b: Book): Uint8Array => writeZip(files(b));
const cellsOf = (json: JSONObject, table = 0): string[][] => {
  const t = (json["content"] as JSONObject[]).filter((n) => n["type"] === "table")[table];
  if (!t) throw new Error("no table");
  return tableRows(t).map((r) => [...r]);
};

describe("EC-XLS-01 · reading an Excel workbook", () => {
  it("reads shared, rich and inline strings, numbers, booleans and error values; a sheet becomes heading + table", async () => {
    const out = await fromXlsx(
      zip({
        shared: [
          "<si><t>Name</t></si>",
          "<si><r><t>Rich </t></r><r><t>text</t></r></si>",
          "<si><t>مرحبا</t></si>",
        ],
        sheets: [
          {
            name: "People",
            xml: `<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Ada</t></is></c><c r="B2"><v>42.5</v></c><c r="C2" t="b"><v>1</v></c><c r="D2" t="e"><v>#DIV/0!</v></c></row></sheetData>`,
          },
        ],
      }),
    );
    expect(out.sheets[0]?.name).toBe("People");
    expect(cellsOf(out.json)).toEqual([
      ["Name", "Rich text", "مرحبا", ""],
      ["Ada", "42.5", "TRUE", "#DIV/0!"],
    ]);
    const json = JSON.stringify(out.json);
    expect(json).toContain('"tableHeader"');
    expect(JSON.stringify((out.json["content"] as JSONObject[])[0])).toContain("People");
    expect(out.report.losses.find((l) => l.type === "cellError")?.count).toBe(1);
  });

  it("cells keep their column even when empty cells are omitted; sparse rows are padded", async () => {
    const out = await fromXlsx(
      zip({
        sheets: [
          {
            name: "S",
            xml: `<sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>b</t></is></c></row><row r="3"><c r="D3" t="inlineStr"><is><t>d</t></is></c></row></sheetData>`,
          },
        ],
      }),
    );
    expect(cellsOf(out.json)).toEqual([
      ["", "b", "", ""],
      ["", "", "", ""],
      ["", "", "", "d"],
    ]);
  });

  it("reads a DEFLATE-compressed workbook (what Excel writes)", async () => {
    const out = await fromXlsx(
      await deflateZip(
        files({
          sheets: [
            { name: "Z", xml: `<sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>` },
          ],
        }),
      ),
    );
    expect(cellsOf(out.json)).toEqual([["7"]]);
  });

  it("round-trips our own export (text and numbers)", async () => {
    const table: JSONObject = {
      type: "table",
      content: [
        ["Item", "Qty"],
        ["Tea", "3"],
        ["حليب", "12.5"],
      ].map((r, i) => ({
        type: "tableRow",
        content: r.map((text) => ({
          type: i === 0 ? "tableHeader" : "tableCell",
          content: [{ type: "paragraph", content: [{ type: "text", text }] }],
        })),
      })),
    };
    const out = await fromXlsx(tableToXlsx(table, "Stock"));
    expect(cellsOf(out.json)).toEqual([...tableRows(table)].map((r) => [...r]));
    expect(out.sheets[0]?.name).toBe("Stock");
  });
});

describe("EC-XLS-02 · dates are dates, not serial numbers", () => {
  it("converts serials by the cell's number format, without a time zone", async () => {
    const styles = `<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/><numFmt numFmtId="165" formatCode="0.00&quot;d&quot;"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs>`;
    const out = await fromXlsx(
      zip({
        styles,
        sheets: [
          {
            name: "D",
            xml: `<sheetData><row r="1"><c r="A1" s="1"><v>45000</v></c><c r="B1" s="2"><v>45000.5</v></c><c r="C1" s="3"><v>45000</v></c><c r="D1" s="0"><v>45000</v></c></row></sheetData>`,
          },
        ],
      }),
    );
    expect(cellsOf(out.json)).toEqual([["2023-03-15", "2023-03-15T12:00:00", "45000", "45000"]]);
  });

  it("knows Excel's 1900 leap-year bug and the 1904 system", () => {
    expect(serialToIso(1)).toBe("1900-01-01");
    expect(serialToIso(59)).toBe("1900-02-28");
    expect(serialToIso(61)).toBe("1900-03-01");
    expect(serialToIso(0, true)).toBe("1904-01-01");
    expect(serialToIso(Number.NaN)).toBeNull();
    expect(serialToIso(-1)).toBeNull();
  });

  it("tells date formats from number formats", () => {
    for (const d of ["yyyy-mm-dd", "d/m/yy", "h:mm AM/PM", "[$-409]mmmm d, yyyy"])
      expect(isDateFormat(d), d).toBe(true);
    for (const n of ["0.00", "#,##0", '0.00"days"', "General", "0%", '"year" 0'])
      expect(isDateFormat(n), n).toBe(false);
  });
});

describe("EC-XLS-03 · nothing is lost silently, nothing executes", () => {
  it("keeps the cached value of a formula (never the formula) and reports formulas, merges and hidden sheets", async () => {
    const out = await fromXlsx(
      zip({
        sheets: [
          {
            name: "Calc",
            xml: `<sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>A1*2</f><v>4</v></c><c r="C1" t="str"><f>CONCAT("=",1)</f><v>=1</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="A2:B2"/></mergeCells>`,
          },
          {
            name: "Secret",
            state: "hidden",
            xml: `<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>`,
          },
        ],
      }),
    );
    expect(cellsOf(out.json)).toEqual([["2", "4", "=1"]]);
    expect(out.sheets.map((s) => s.name)).toEqual(["Calc"]);
    const losses = Object.fromEntries(out.report.losses.map((l) => [l.type, l.count]));
    expect(losses).toMatchObject({ formula: 2, mergedCells: 1, hiddenSheet: 1 });
    expect(JSON.stringify(out.json)).not.toContain("A1*2");
  });

  it("caps rows, columns and sheets and says so", async () => {
    const rows = Array.from(
      { length: 30 },
      (_, r) =>
        `<row r="${r + 1}"><c r="A${r + 1}"><v>${r}</v></c><c r="E${r + 1}"><v>1</v></c></row>`,
    ).join("");
    const out = await fromXlsx(
      zip({
        sheets: [
          { name: "Big", xml: `<sheetData>${rows}</sheetData>` },
          { name: "Two", xml: "<sheetData/>" },
          { name: "Three", xml: "<sheetData/>" },
        ],
      }),
      { maxRows: 10, maxCols: 3, maxSheets: 2 },
    );
    expect(out.sheets).toHaveLength(2);
    expect(out.sheets[0]?.rows).toHaveLength(10);
    expect(out.sheets[0]?.rows[0]).toEqual(["0"]); // column E (index 4) is beyond maxCols and was dropped
    expect(out.sheets[0]?.truncated).toBe(true);
    expect(out.report.losses.find((l) => l.type === "truncated")?.count).toBe(2);
  });

  it("refuses DOCTYPE/entities, ignores a rels target that escapes the package, and rejects non-workbooks", async () => {
    await expect(
      fromXlsx(
        zip({
          sheets: [{ name: "X", xml: "<sheetData/>" }],
          shared: [],
        }).slice(),
      ),
    ).resolves.toBeDefined();
    const bomb = files({ sheets: [{ name: "X", xml: "<sheetData/>" }] }).map((f) =>
      f.path === "xl/workbook.xml"
        ? {
            ...f,
            data: enc.encode(
              `<!DOCTYPE x [<!ENTITY a "aaaa">]>${new TextDecoder().decode(f.data)}`,
            ),
          }
        : f,
    );
    await expect(fromXlsx(writeZip(bomb))).rejects.toThrow();
    const escaped = await fromXlsx(
      zip({ sheets: [{ name: "Out", target: "../../etc/passwd", xml: "<sheetData/>" }] }),
    );
    expect(escaped.sheets).toEqual([]);
    await expect(
      fromXlsx(writeZip([{ path: "hello.txt", data: enc.encode("x") }])),
    ).rejects.toThrow(/workbook/);
  });

  it("text that looks like a formula or markup stays inert text", async () => {
    const out = await fromXlsx(
      zip({
        sheets: [
          {
            name: "Inj",
            xml: `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>=HYPERLINK("http://evil","x")</t></is></c><c r="B1" t="inlineStr"><is><t>&lt;script&gt;alert(1)&lt;/script&gt;</t></is></c></row></sheetData>`,
          },
        ],
      }),
    );
    expect(cellsOf(out.json)).toEqual([
      ['=HYPERLINK("http://evil","x")', "<script>alert(1)</script>"],
    ]);
  });
});
