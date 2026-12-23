import { describe, expect, it } from "vitest";
import { createEditor as createFull, LOCALES } from "../src/index.ts";
import { createEditor as createLean } from "../src/lean.ts";
import { comment } from "../src/profiles.ts";

describe("EC-PKG-08 · locales: the full entries resolve names, the lean entries stay English-only", () => {
  it('the full entry resolves locale: "ar" to the Arabic catalogue (right-to-left, translated messages)', () => {
    const e = createFull({ preset: "comment", locale: "ar" });
    expect(e.locale).toBe("ar");
    expect(e.dir).toBe("rtl");
    expect(e.t.t("search.find")).not.toBe(createFull({ preset: "comment" }).t.t("search.find"));
    e.destroy();
  });

  it("a lean editor does not carry the Arabic catalogue: the name falls back to English …", () => {
    const e = createLean({ ...comment, locale: "ar" });
    expect(e.locale).toBe("en");
    expect(e.dir).toBe("ltr");
    e.destroy();
  });

  it("… and takes a definition when the host wants Arabic", () => {
    const ar = LOCALES["ar"];
    expect(ar).toBeDefined();
    const e = createLean({ ...comment, ...(ar ? { locale: ar } : {}) });
    expect(e.locale).toBe("ar");
    expect(e.dir).toBe("rtl");
    e.destroy();
  });

  it("an unknown id is English everywhere", () => {
    expect(createFull({ preset: "comment", locale: "xx" }).locale).toBe("en");
  });
});
