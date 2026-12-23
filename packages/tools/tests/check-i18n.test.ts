import { describe, expect, it } from "vitest";
import { compareCatalogues, paramsOf } from "../src/checks/check-i18n.ts";

describe("EC-I18N-12 · locale completeness check", () => {
  it("reads parameters from `{name}` and plural heads, not from the branches' text", () => {
    expect(paramsOf("Hello {name}")).toEqual(["name"]);
    expect(paramsOf("{count, plural, one {# row} other {# rows}}")).toEqual(["count"]);
    expect(paramsOf("{count, plural, one {Added # to {list}} other {Added # to {list}}}")).toEqual([
      "count",
    ]);
    expect(paramsOf("no params")).toEqual([]);
  });

  it("reports missing keys, extra keys, differing parameters, a missing plural `other` and unbalanced braces", () => {
    const en = { a: "Hi {name}", b: "{n, plural, one {# x} other {# xs}}", c: "plain", d: "{x}" };
    const ar = { a: "مرحبا", b: "{n, plural, one {# س}}", c: "", e: "extra", d: "{x" };
    const messages = compareCatalogues("t", en, ar, "ar").map((f) => f.message);
    expect(messages.some((m) => m.includes('"a": parameters differ'))).toBe(true);
    expect(messages.some((m) => m.includes('"b": the ar plural has no "other"'))).toBe(true);
    expect(messages.some((m) => m.includes('empty "c"'))).toBe(true);
    expect(messages.some((m) => m.includes('"d": unbalanced'))).toBe(true);
    expect(messages.some((m) => m.includes('"e"'))).toBe(true);
  });

  it("a faithful translation has no findings", () => {
    expect(compareCatalogues("t", { a: "Hi {name}" }, { a: "أهلاً {name}" }, "ar")).toEqual([]);
  });
});
