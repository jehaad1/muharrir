import { describe, expect, it } from "vitest";
import {
  computeFormulas,
  type Field,
  type FormulaErrorValue,
  fieldRefs,
  parseFormula,
  renameFieldRef,
  validateFormula,
} from "../src/index.ts";
import { CTX, rows } from "./fixtures.ts";

const base: Field[] = [
  { id: "price", name: "Price", type: "number" },
  { id: "qty", name: "Qty", type: "number" },
  { id: "name", name: "Name", type: "text" },
  { id: "due", name: "Due", type: "date" },
  {
    id: "tags",
    name: "Tags",
    type: "multiSelect",
    options: [{ id: "x", label: "Xray", color: "gray" }],
  },
];

function run(
  expression: string,
  resultType: "number" | "text" | "boolean" | "date" = "number",
  row: Record<string, never | string | number | readonly string[]> = {
    price: 4,
    qty: 3,
    name: "Ada",
    due: "2026-03-09",
    tags: ["x"],
  },
): unknown {
  const f: Field = { id: "f", name: "F", type: "formula", expression, resultType };
  const data = rows([row as never]);
  return computeFormulas(data, [...base, f], CTX).get("r1")?.["f"];
}
const isErr = (v: unknown): v is FormulaErrorValue =>
  typeof v === "object" && v !== null && "error" in v;
const code = (v: unknown): string => (isErr(v) ? v.error : "ok");

describe("EC-DBX-06 · formula parser", () => {
  it("parses precedence and associativity", () => {
    expect(run("2 + 3 * 4")).toBe(14);
    expect(run("(2 + 3) * 4")).toBe(20);
    expect(run("2 ^ 3 ^ 2")).toBe(512);
    expect(run("-2 ^ 2")).toBe(4); // unary binds tighter, like a calculator
    expect(run("10 - 4 - 3")).toBe(3);
  });
  it("ternary and comparison", () => {
    expect(run('prop("Price") > 3 ? 1 : 0')).toBe(1);
    expect(run('prop("Price") == 4 && prop("Qty") != 3 ? 1 : 2')).toBe(2);
  });
  it("reports syntax errors with a position, never throws", () => {
    for (const bad of ["", "1 +", "(1", "foo", "1 = 1", '"open', "1 2", ")", "@"]) {
      const r = parseFormula(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.error.pos).toBeGreaterThanOrEqual(0);
    }
    expect(code(run("1 +"))).toBe("#ERR");
  });
  it("EC-DB-01 formula limits: deep nesting, huge source and huge ASTs end in errors, not hangs", () => {
    expect(parseFormula(`${"(".repeat(200)}1${")".repeat(200)}`).ok).toBe(false);
    expect(parseFormula("1+".repeat(400) + "1").ok).toBe(false);
    expect(parseFormula("1".repeat(5000)).ok).toBe(false);
    expect(parseFormula(`${"-".repeat(500)}1`).ok).toBe(false);
  });
});

describe("EC-DBX-07 · formula evaluation", () => {
  it("math", () => {
    expect(run('prop("Price") * prop("Qty") * (1 - 0.25)')).toBe(9);
    expect(run("round(2.345, 2)")).toBe(2.35);
    expect(
      run(
        "sum(1, 2, 3) + min(4, 2) + max(1, 9) + abs(-1) + floor(1.9) + ceil(1.1) + pow(2, 3) + sqrt(9)",
      ),
    ).toBe(6 + 2 + 9 + 1 + 1 + 2 + 8 + 3);
  });
  it("text, with Unicode code points", () => {
    expect(run('concat(prop("Name"), "-", 1)', "text")).toBe("Ada-1");
    expect(run('upper(prop("Name")) + "!"', "text")).toBe("ADA!");
    expect(run('length("😀a")')).toBe(2);
    expect(run('slice("😀bc", 1)', "text")).toBe("bc");
    expect(run('replace("a.b.c", ".", "")', "text")).toBe("abc");
    expect(run('contains("hello", "ell")', "boolean")).toBe(true);
    expect(run('toNumber("1,234.5")')).toBe(1234.5);
  });
  it("lists", () => {
    expect(run('join(prop("Tags"), "/")', "text")).toBe("Xray");
    expect(run('contains(prop("Tags"), "Xray")', "boolean")).toBe(true);
    expect(run('count(prop("Tags"))')).toBe(1);
  });
  it("dates", () => {
    expect(run('dateBetween(now(), prop("Due"), "days")')).toBe(1); // 09 → 10 12:00
    expect(run('dateBetween(prop("Due"), today(), "days")')).toBe(-1);
    expect(run('dateAdd(prop("Due"), 1, "month")', "date")).toBe("2026-04-09");
    expect(run('dateAdd("x", 1, "days")', "date")).not.toBe("2026-04-09");
    expect(run('formatDate(prop("Due"), "DD/MM/YYYY")', "text")).toBe("09/03/2026");
    expect(
      run('weekday(prop("Due")) + year(prop("Due")) + month(prop("Due")) + day(prop("Due"))'),
    ).toBe(1 + 2026 + 3 + 9);
    expect(run('prop("Due") + 2', "date")).toBe("2026-03-11");
  });
  it("month arithmetic clamps the day (Jan 31 + 1 month = Feb 28)", () => {
    expect(run('dateAdd("2026-01-31", 1, "months")', "date", { due: "2026-01-31" })).not.toBeNull();
    expect(run('dateAdd(prop("Due"), 1, "months")', "date", { due: "2026-01-31" })).toBe(
      "2026-02-28",
    );
  });
  it("logic is lazy: the untaken branch is never evaluated", () => {
    expect(run("if(true, 1, 1 / 0)")).toBe(1);
    expect(run('ifs(false, 1, prop("Qty") > 2, 2, 3)')).toBe(2);
    expect(run("or(true, 1 / 0)", "boolean")).toBe(true);
    expect(run("and(false, 1 / 0)", "boolean")).toBe(false);
    expect(run('empty(prop("Name"))', "boolean", { name: "" })).toBe(true);
  });
  it("empty cells behave like blanks in a sheet: 0 in math, '' in text", () => {
    expect(run('prop("Price") + 1', "number", {})).toBe(1);
    expect(run('"x" + prop("Name")', "text", {})).toBe("x");
  });
});

describe("EC-DB-01 · formula errors are values, never exceptions", () => {
  it("division, type, name, reference, unit and limit errors", () => {
    expect(code(run("1 / 0"))).toBe("#DIV/0");
    expect(code(run('"a" * 2'))).toBe("#TYPE");
    expect(code(run("nope(1)"))).toBe("#NAME");
    expect(code(run('prop("Missing")'))).toBe("#REF");
    expect(code(run('dateAdd(now(), 1, "fortnights")', "date"))).toBe("#ERR");
    expect(code(run("sqrt(-1)"))).toBe("#NUM");
    expect(code(run("round()"))).toBe("#ERR");
    expect(code(run("2 ^ 5000"))).toBe("#NUM");
    expect(code(run('"a" + 1 > 1 ? 1 : 2', "number"))).toBe("#TYPE");
  });
  it("a result of the wrong type is #TYPE, text coerces", () => {
    expect(code(run('"abc"', "number"))).toBe("#TYPE");
    expect(run("1", "text")).toBe("1");
  });
  it("the node cap bounds work: a 250-term sum evaluates, a 400-term one is rejected up front", () => {
    expect(run(`${"1+".repeat(249)}1`)).toBe(250);
    expect(code(run(`${"1+".repeat(400)}1`))).toBe("#ERR");
  });
});

describe("EC-DB-01 · formula cycles and dependencies", () => {
  it("detects direct, indirect and downstream cycles; unrelated formulas still compute", () => {
    const fields: Field[] = [
      ...base,
      { id: "a", name: "A", type: "formula", expression: 'prop("B") + 1', resultType: "number" },
      { id: "b", name: "B", type: "formula", expression: 'prop("A") + 1', resultType: "number" },
      {
        id: "self",
        name: "Self",
        type: "formula",
        expression: 'prop("Self")',
        resultType: "number",
      },
      {
        id: "down",
        name: "Down",
        type: "formula",
        expression: 'prop("A") * 2',
        resultType: "number",
      },
      {
        id: "ok",
        name: "Ok",
        type: "formula",
        expression: 'prop("Price") + 1',
        resultType: "number",
      },
    ];
    const out = computeFormulas(rows([{ price: 4 }]), fields, CTX).get("r1") ?? {};
    for (const id of ["a", "b", "self", "down"]) expect(code(out[id]), id).toBe("#CYCLE");
    expect(out["ok"]).toBe(5);
  });
  it("formulas read other formulas in dependency order", () => {
    const fields: Field[] = [
      ...base,
      {
        id: "late",
        name: "Late",
        type: "formula",
        expression: 'prop("Mid") * 2',
        resultType: "number",
      },
      {
        id: "mid",
        name: "Mid",
        type: "formula",
        expression: 'prop("Price") + 1',
        resultType: "number",
      },
    ];
    expect(computeFormulas(rows([{ price: 4 }]), fields, CTX).get("r1")?.["late"]).toBe(10);
  });
  it("an error in a dependency propagates as an error value", () => {
    const fields: Field[] = [
      ...base,
      { id: "bad", name: "Bad", type: "formula", expression: "1 / 0", resultType: "number" },
      {
        id: "use",
        name: "Use",
        type: "formula",
        expression: 'prop("Bad") + 1',
        resultType: "number",
      },
    ];
    expect(code(computeFormulas(rows([{}]), fields, CTX).get("r1")?.["use"])).toBe("#ERR");
  });
});

describe("EC-DBX-08 · formula tooling", () => {
  it("fieldRefs / validate / rename", () => {
    expect(fieldRefs('prop("A") + prop("B c")').map((r) => r.name)).toEqual(["A", "B c"]);
    expect(validateFormula('prop("Price") + 1', base)).toBeNull();
    expect(validateFormula('prop("Nope")', base)?.message).toMatch(/no field/);
    expect(validateFormula("frob(1)", base)?.message).toMatch(/Unknown function/);
    expect(validateFormula("1 +", base)?.message).toBeTruthy();
    expect(
      validateFormula(
        'prop("F")',
        [...base, { id: "f", name: "F", type: "formula", expression: "", resultType: "number" }],
        "f",
      )?.message,
    ).toMatch(/itself/);
    expect(renameFieldRef('prop("Price") * prop("Price Tax") + "Price"', "Price", "Cost")).toBe(
      'prop("Cost") * prop("Price Tax") + "Price"',
    );
  });
});
