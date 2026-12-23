import { build, readZip } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import {
  columnLetters,
  csvToTable,
  parseCsv,
  tableRows,
  tableToCsv,
  tableToXlsx,
} from "../src/index.ts";
import { parseXml, textOf } from "../src/xml.ts";

const { p, text } = build;
const cell = (type: string, value: string) => ({ type, content: [p(text(value))] });
const table = (rows: string[][]) => ({
  type: "table",
  content: rows.map((r, i) => ({
    type: "tableRow",
    content: r.map((v) => cell(i === 0 ? "tableHeader" : "tableCell", v)),
  })),
});

describe("EC-DCX-04 · table CSV", () => {
  it("quotes per RFC 4180 and round-trips commas, quotes, newlines and Arabic", () => {
    const rows = [
      ["Name", "Note"],
      ["A, B", 'say "hi"'],
      ["multi\nline", "مرحبا"],
    ];
    const csv = tableToCsv(table(rows));
    expect(csv).toContain('"A, B","say ""hi"""');
    expect(parseCsv(csv)).toEqual(rows);
    expect(tableRows(csvToTable(csv))).toEqual(rows);
  });

  it("neutralises spreadsheet formulas (CSV injection) but leaves numbers alone", () => {
    const csv = tableToCsv(table([["x"], ["=SUM(A1:A9)"], ["+1+1"], ["@cmd"], ["-5"], ["-a"]]));
    const lines = parseCsv(csv).map((r) => r[0]);
    expect(lines).toEqual(["x", "'=SUM(A1:A9)", "'+1+1", "'@cmd", "-5", "'-a"]);
    expect(tableToCsv(table([["="]]), { formulaGuard: false })).toContain("=");
  });

  it("parses BOM, semicolon and tab separated input, ragged rows and caps size", () => {
    expect(parseCsv("﻿a;b\r\nc;d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parseCsv("a\tb\nc\td")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    const ragged = csvToTable("h1,h2,h3\nonly");
    expect(tableRows(ragged)).toEqual([
      ["h1", "h2", "h3"],
      ["only", "", ""],
    ]);
    expect(tableRows(csvToTable("a\n".repeat(50), { maxRows: 5 }))).toHaveLength(5);
    expect(tableRows(csvToTable(""))).toEqual([[""]]);
  });
});

describe("EC-DCX-05 · table XLSX", () => {
  it("writes a one-sheet workbook with numbers as numbers and text as inline strings, never formulas", () => {
    const bytes = tableToXlsx(
      table([
        ["Item", "Qty"],
        ["Apple", "3"],
        ["=1+1", "2.5"],
      ]),
      "Stock/2026",
    );
    const files = new Map(readZip(bytes).map((e) => [e.path, new TextDecoder().decode(e.data)]));
    for (const [, xml] of files) parseXml(xml);
    const sheet = files.get("xl/worksheets/sheet1.xml") ?? "";
    expect(sheet).toContain('<c r="B2"><v>3</v></c>');
    expect(sheet).toContain('<c r="B3"><v>2.5</v></c>');
    expect(sheet).toContain('t="inlineStr"');
    expect(sheet).not.toContain("<f>");
    expect(textOf(parseXml(sheet))).toContain("=1+1");
    expect(files.get("xl/workbook.xml")).toContain(
      'name="Stock Slash 2026"'.replace(" Slash ", " "),
    );
  });

  it("column letters carry past Z", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnLetters)).toEqual([
      "A",
      "Z",
      "AA",
      "AB",
      "ZZ",
      "AAA",
    ]);
  });
});
