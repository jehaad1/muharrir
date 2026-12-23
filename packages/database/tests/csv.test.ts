import { describe, expect, it } from "vitest";
import {
  cellsFromStrings,
  exportCsv,
  type Field,
  guardFormula,
  inferFields,
  parseCsv,
} from "../src/index.ts";
import { CTX, FIELDS, makeIds, rows } from "./fixtures.ts";

describe("EC-DBX-11 · CSV parse (RFC 4180)", () => {
  it("quotes, escaped quotes, embedded newlines and CRLF", () => {
    const t = parseCsv('a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\r\n1,2,3');
    expect(t.rows).toEqual([
      ["a", "b", "c"],
      ["x, y", 'he said "hi"', "line1\nline2"],
      ["1", "2", "3"],
    ]);
  });
  it("BOM is stripped; delimiter is detected (; and tab)", () => {
    expect(parseCsv("﻿a;b\n1;2").rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv("a\tb\n1\t2").delimiter).toBe("\t");
  });
  it("trailing newline and blank lines do not create rows; an empty last cell survives", () => {
    expect(parseCsv("a,b\n1,\n\n").rows).toEqual([
      ["a", "b"],
      ["1", ""],
    ]);
  });
  it("hostile input terminates: unterminated quote, huge row/column counts", () => {
    expect(parseCsv('a,b\n"never closed,1\n2,3').rows.length).toBeGreaterThan(0);
    const wide = parseCsv(Array.from({ length: 500 }, (_, i) => i).join(","));
    expect(wide.truncated).toBe(true);
    expect(wide.rows[0]).toHaveLength(200);
  });
});

describe("EC-DBX-12 · CSV export and spreadsheet-formula injection", () => {
  it("round-trips values with commas, quotes, Arabic and newlines", () => {
    const fields: Field[] = [
      { id: "name", name: "Name", type: "text" },
      { id: "n", name: "Qty", type: "number" },
    ];
    const data = rows([
      { name: 'a, "b"\nc', n: 1.5 },
      { name: "كتاب", n: -2 },
    ]);
    const csv = exportCsv(fields, data, CTX);
    expect(csv.startsWith("﻿")).toBe(true);
    const back = parseCsv(csv);
    expect(back.rows[1]).toEqual(['a, "b"\nc', "1.5"]);
    expect(back.rows[2]).toEqual(["كتاب", "-2"]);
  });
  it("text that would run as a formula is neutralised; numbers are not", () => {
    expect(guardFormula("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(guardFormula("@SUM(1)")).toBe("'@SUM(1)");
    expect(guardFormula("plain")).toBe("plain");
    const fields: Field[] = [
      { id: "name", name: "=evil", type: "text" },
      { id: "n", name: "N", type: "number" },
    ];
    const csv = exportCsv(fields, rows([{ name: "+1+1", n: -5 }]), CTX, { bom: false });
    expect(csv).toBe("'=evil,N\r\n'+1+1,-5\r\n");
  });
  it("select labels, multi-select, dates and checkboxes export as readable text", () => {
    const csv = exportCsv(
      FIELDS,
      rows([{ name: "A", s: "a", m: ["x", "y"], d: "2026-03-09", c: true }]),
      CTX,
      { bom: false },
    );
    expect(csv.split("\r\n")[1]).toBe('A,,Alpha,"X, Y",2026-03-09,true');
  });
});

describe("EC-DBX-13 · CSV import typing", () => {
  it("infers numbers, dates, checkboxes, selects and text", () => {
    const table = [
      ["Name", "Qty", "When", "Ok", "Kind"],
      ...Array.from({ length: 8 }, (_, i) => [
        `n${i}`,
        String(i),
        `2026-01-0${i + 1}`,
        i % 2 ? "yes" : "no",
        i % 2 ? "red" : "blue",
      ]),
    ];
    const f = inferFields(table, makeIds());
    expect(f.map((x) => x.type)).toEqual(["text", "number", "date", "checkbox", "select"]);
  });
  it("converts strings to typed cells and leaves bad values empty", () => {
    const fields = inferFields(
      [
        ["Qty", "When"],
        ["1,5", "2026-03-09"],
        ["2", "2026-03-10"],
      ],
      makeIds(),
    );
    const first = cellsFromStrings(fields, ["1,5", "2026-03-09"], CTX);
    expect(Object.values(first)).toEqual([1.5, "2026-03-09"]);
    expect(Object.keys(cellsFromStrings(fields, ["x", "nope"], CTX))).toEqual([]);
  });
});
