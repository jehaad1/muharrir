import { describe, expect, it } from "vitest";
import { createTranslator, LOCALES, pseudoLocale } from "../src/index.ts";

describe("EC-I18N-11 · pseudo-locale", () => {
  const pseudo = pseudoLocale(LOCALES["en"] as never);
  const t = createTranslator(pseudo);
  it("accents the text, pads it, and keeps params and plural syntax working", () => {
    expect(t.t("common.cancel")).toMatch(/^⟦Çáñçéł·*⟧$/);
    expect(t.t("block.heading", { level: 3 })).toContain("3");
    expect(t.t("block.heading", { level: 3 })).toMatch(/^⟦Ĥéáďíñĝ 3/);
    expect(t.t("search.matches", { count: 1 })).toContain("1");
    expect(t.t("search.matches", { count: 5 })).toContain("5");
  });
  it("covers exactly the English keys and is longer than the original", () => {
    expect(Object.keys(pseudo.messages).sort()).toEqual(
      Object.keys(LOCALES["en"]?.messages ?? {}).sort(),
    );
    expect((pseudo.messages["editor.label"] ?? "").length).toBeGreaterThan(
      (LOCALES["en"]?.messages["editor.label"] ?? "").length,
    );
  });
});
