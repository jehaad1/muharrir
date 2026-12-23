import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type FoldConfig, fold, unfoldRange } from "../src/search/fold.ts";

const base: FoldConfig = {
  caseSensitive: false,
  ignoreDiacritics: true,
  arabicFolding: "standard",
  locale: "en",
};

describe("EC-FND-08 · folding maps back to exact original ranges (memoized, map-free fast paths)", () => {
  it("keeps positions without allocating maps when folding preserves every UTF-16 position", () => {
    const f = fold("Héllo Wörld ÉCOLE", { ...base, ignoreDiacritics: false });
    expect(f.norm).toBe("héllo wörld école");
    expect(f.start).toBeNull();
    expect(unfoldRange(f, 6, 11)).toEqual({ start: 6, end: 11 });
  });

  it("builds maps from the first length-changing character and they stay exact", () => {
    const text = "abc café déjà-vu ﬁne";
    const f = fold(text, base);
    expect(f.norm).toBe("abc cafe deja-vu fine");
    for (const needle of ["cafe", "deja-vu", "fine"]) {
      const at = f.norm.indexOf(needle);
      const { start, end } = unfoldRange(f, at, at + needle.length);
      expect(
        text.slice(start, end).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase(),
      ).toContain(needle.replace("-", "-"));
    }
    const at = f.norm.indexOf("fine");
    expect(unfoldRange(f, at, at + 4)).toEqual({ start: text.indexOf("ﬁne"), end: text.length });
  });

  it("property: the memoized path equals folding each character independently, and ranges stay inside the text", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 40 }), fc.boolean(), (text, strip) => {
        const config: FoldConfig = { ...base, ignoreDiacritics: strip };
        const whole = fold(text, config);
        let norm = "";
        for (const ch of text) norm += fold(ch, config).norm;
        if (whole.norm !== norm) return false;
        const { start, end } = unfoldRange(whole, 0, whole.norm.length);
        return start >= 0 && end <= text.length + 0;
      }),
      { numRuns: 300 },
    );
  });

  it("Turkish dotted/dotless i follows the locale (the memo is per config, not global)", () => {
    const tr = fold("I", { ...base, locale: "tr" }).norm;
    const en = fold("I", { ...base, locale: "en" }).norm;
    expect(tr).toBe("ı");
    expect(en).toBe("i");
  });
});
