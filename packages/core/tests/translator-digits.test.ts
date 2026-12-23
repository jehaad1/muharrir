import { describe, expect, it } from "vitest";
import { createTranslator, EN_LOCALE, LOCALES } from "../src/i18n/index.ts";

const ar = LOCALES["ar"];

describe("EC-LOC-08 · numbers in messages follow the chosen digits", () => {
  it("number() groups by the locale and writes the chosen digits; plural `#` follows", () => {
    if (!ar) throw new Error("no ar");
    const t = createTranslator(ar, EN_LOCALE);
    t.setDigits("arab");
    expect(t.number(4800)).toBe("٤٬٨٠٠");
    expect(t.t("find.replaced", { count: 4800 })).toContain("٤٬٨٠٠");
    t.setDigits("latn");
    expect(t.number(4800)).toBe("4,800");
    expect(t.t("find.replaced", { count: 4800 })).toContain("4,800");
  });

  it("a locale tag that already carries extensions still takes the digits", () => {
    const t = createTranslator({ ...EN_LOCALE, intl: "en-u-ca-gregory" });
    expect(t.number(1200)).toBe("1,200");
    t.setDigits("arab");
    expect(t.number(1200)).toBe("١٬٢٠٠");
    t.setDigits(undefined);
    expect(t.number(1200)).toBe("1,200");
  });
});
