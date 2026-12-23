import { createTranslator, LOCALES } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { arMessages } from "../src/i18n/ar.ts";
import { enMessages } from "../src/i18n/en.ts";
import { DATABASE_MESSAGES, ensureDatabaseMessages } from "../src/i18n/index.ts";

const base = (id: "en" | "ar"): ReturnType<typeof createTranslator> =>
  createTranslator(LOCALES[id] as never, LOCALES["en"] as never);

describe("EC-I18N-10 · database messages live in @muharrir/database", () => {
  it("the Arabic catalogue has exactly the English keys", () => {
    expect(Object.keys(arMessages).sort()).toEqual(Object.keys(enMessages).sort());
  });
  it("core does not know the keys until the package registers them; then both locales work", () => {
    const en = base("en");
    expect(en.has("database.sort")).toBe(false);
    ensureDatabaseMessages(en);
    expect(en.t("database.sort" as never)).toBe(enMessages["database.sort"]);
    const ar = base("ar");
    ensureDatabaseMessages(ar);
    expect(ar.t("database.sort" as never)).toBe(arMessages["database.sort"]);
  });
  it("registration is per translator (two editors never share) and idempotent", () => {
    const a = base("en");
    const b = base("en");
    ensureDatabaseMessages(a);
    ensureDatabaseMessages(a);
    expect(a.has("database.filter")).toBe(true);
    expect(b.has("database.filter")).toBe(false);
  });
  it("a locale without database messages falls back to English; hosts can add their own", () => {
    const fr = createTranslator(
      { id: "fr", dir: "ltr", messages: { "common.close": "Fermer" } },
      LOCALES["en"] as never,
    );
    ensureDatabaseMessages(fr);
    expect(fr.tx("database.sort")).toBe(enMessages["database.sort"]);
    fr.extend({ fr: { "database.sort": "Trier" } });
    expect(fr.tx("database.sort")).toBe("Trier");
    expect(DATABASE_MESSAGES["en"]).toBe(enMessages);
  });
});
