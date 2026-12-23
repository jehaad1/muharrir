import { describe, expect, it } from "vitest";
import { createMetrics } from "../src/diagnostics/metrics.ts";
import { builtinFeatureList } from "../src/features/index.ts";
import type { JSONObject } from "../src/index.ts";
import {
  asBlockId,
  assertNever,
  build,
  CURRENT_SCHEMA_VERSION,
  createContentEngine,
  createEditor,
  createIdGenerator,
  createTranslator,
  defineFeature,
  detectDir,
  err,
  isBlockId,
  isRecord,
  jsonEqual,
  LOCALES,
  localeDir,
  MuharrirError,
  migrateDoc,
  ok,
  seededRng,
  stableStringify,
  toMuharrirError,
  unwrap,
} from "../src/index.ts";
import { htmlToJSON } from "../src/io/from-html.ts";
import { docToText, textToJSON } from "../src/io/text.ts";
import { resolveFeatures } from "../src/registry/resolve.ts";

const para = (text: string): JSONObject => build.p(build.text(text));
const make = (o: Parameters<typeof createEditor>[0] = {}) =>
  createEditor({ content: build.doc(para("a"), para("b")), ...o });

describe("i18n (EC-I18N)", () => {
  it("interpolates params and picks plural categories per locale (en and Arabic six-form)", () => {
    const en = createTranslator(LOCALES["en"] as never);
    expect(en.t("search.matches", { count: 0 })).toBe("No matches");
    expect(en.t("search.matches", { count: 1 })).toBe("1 match");
    expect(en.t("search.matches", { count: 1234 })).toBe("1,234 matches");
    expect(en.t("block.heading", { level: 2 })).toBe("Heading 2");
    const ar = createTranslator(LOCALES["ar"] as never);
    expect(ar.dir).toBe("rtl");
    expect(ar.t("search.matches", { count: 0 })).toBe("لا نتائج");
    expect(ar.t("search.matches", { count: 2 })).toBe("نتيجتان");
    expect(ar.t("search.matches", { count: 3 })).toContain("نتائج");
    expect(ar.t("search.matches", { count: 11 })).toContain("نتيجة");
  });

  it("falls back to the fallback locale, then to the key; feature messages override; has() reports", () => {
    const partial = { id: "xx", dir: "ltr" as const, messages: { "common.close": "Fermer" } };
    const tr = createTranslator(partial, LOCALES["en"] as never, { "x.custom": "Hi {name}" });
    expect(tr.t("common.close")).toBe("Fermer");
    expect(tr.t("common.cancel")).toBe("Cancel");
    expect(tr.tx("x.custom", { name: "Sara" })).toBe("Hi Sara");
    expect(tr.tx("missing.key")).toBe("missing.key");
    expect(tr.has("common.cancel")).toBe(true);
    expect(tr.has("nope")).toBe(false);
    expect(tr.tx("x.custom")).toBe("Hi {name}");
  });

  it("the Arabic catalogue is complete for every typed key", () => {
    expect(Object.keys(LOCALES["ar"]?.messages ?? {}).sort()).toEqual(
      Object.keys(LOCALES["en"]?.messages ?? {}).sort(),
    );
  });

  it("direction helpers: locale defaults and first-strong detection", () => {
    expect(localeDir("ar-SA")).toBe("rtl");
    expect(localeDir("he")).toBe("rtl");
    expect(localeDir("en-US")).toBe("ltr");
    expect(detectDir("123 مرحبا")).toBe("rtl");
    expect(detectDir("hello مرحبا")).toBe("ltr");
    expect(detectDir("שלום")).toBe("rtl");
    expect(detectDir("1234 ...")).toBeNull();
  });

  it("editor exposes the locale translator", () => {
    const e = make({ locale: "ar" });
    expect(e.t.dir).toBe("rtl");
    expect(e.t.t("history.undo")).toBe("تراجع");
    e.destroy();
  });
});

describe("schema versioning & migration (EC-VER)", () => {
  it("v0 (explicit) migrates to v1 and renames legacy nodes; current stays untouched", () => {
    const old = {
      type: "doc",
      attrs: { schemaVersion: 0 },
      content: [{ type: "horizontalRule" }],
    } as JSONObject;
    const m = migrateDoc(old);
    expect(m.status).toBe("migrated");
    expect(m.to).toBe(CURRENT_SCHEMA_VERSION);
    expect(JSON.stringify(m.json)).toContain("divider");
    expect(
      migrateDoc({ type: "doc", attrs: { schemaVersion: CURRENT_SCHEMA_VERSION } }).status,
    ).toBe("current");
  });

  it("a newer document opens read-only (never rewritten); `refuse` throws", () => {
    const newer = { type: "doc", attrs: { schemaVersion: 99 }, content: [para("x")] } as JSONObject;
    const e = createEditor({ content: newer });
    expect(e.mode).toBe("readOnly");
    expect(e.commands.setHeading({ level: 1 })).toBe(false);
    expect(() => createEditor({ content: newer, allowNewer: "refuse" })).toThrow(/newer/);
    expect(migrateDoc(newer, { allowNewer: "refuse" }).issues[0]?.severity).toBe("error");
  });

  it("reports a missing migration instead of silently skipping it", () => {
    const m = migrateDoc({ type: "doc", attrs: { schemaVersion: 0 } }, { migrations: {} });
    expect(m.issues.map((i) => i.code)).toContain("missing-migration");
  });
});

describe("feature resolution (EC-FTR)", () => {
  const catalogue = new Map(builtinFeatureList.map((f) => [f.id, f]));
  const system = ["doc", "paragraph", "blockIds", "blockAttrs"];
  const preset = (features: string[]) => ({ id: "t", description: "", features });

  it("typos get a did-you-mean hint; disabling a system feature is refused", () => {
    expect(() =>
      resolveFeatures({ preset: preset([]), catalogue, system, features: { headin: true } }),
    ).toThrow(/Unknown feature "headin".*Did you mean "heading"/);
    expect(() =>
      resolveFeatures({ preset: preset([]), catalogue, system, features: { paragraph: false } }),
    ).toThrow(/cannot be disabled/);
  });

  it("missing requirements auto-disable the dependent (with an issue) or throw when strict", () => {
    const loose = resolveFeatures({
      preset: preset(["bulletList"]),
      catalogue,
      system,
      features: { listItem: false },
    });
    expect(loose.features.map((f) => f.def.id)).not.toContain("bulletList");
    expect(loose.issues[0]?.code).toBe("missing-requirement");
    expect(() =>
      resolveFeatures({
        preset: preset(["bulletList"]),
        catalogue,
        system,
        features: { listItem: false },
        strict: true,
      }),
    ).toThrow(/requires "listItem".*features: \{ listItem: true \}/);
  });

  it("history conflicts with collaborative undo; cycles are detected; order is dependency-first", () => {
    const collabUndo = defineFeature({ id: "collabUndo", group: "collab", extensions: () => [] });
    expect(() =>
      resolveFeatures({
        preset: preset(["history"]),
        catalogue,
        system,
        extend: [collabUndo],
        features: { collabUndo: true },
      }),
    ).toThrow(/conflicts/);
    const a = defineFeature({ id: "a", group: "inline", requires: ["b"], extensions: () => [] });
    const b = defineFeature({ id: "b", group: "inline", requires: ["a"], extensions: () => [] });
    expect(() =>
      resolveFeatures({
        preset: preset(["a", "b"]),
        catalogue: new Map([...catalogue, ["a", a], ["b", b]]),
        system,
      }),
    ).toThrow(/cycle/);
    const r = resolveFeatures({
      preset: preset(["heading", "bulletList", "listItem"]),
      catalogue,
      system,
    });
    const ids = r.features.map((f) => f.def.id);
    expect(ids.indexOf("listItem")).toBeLessThan(ids.indexOf("bulletList"));
    expect(ids[ids.length - 1]).toBe("blockAttrs");
  });

  it("custom features can be added and options merge over defaults", () => {
    const custom = defineFeature({
      id: "badge",
      group: "inline",
      options: { tone: "info", size: 1 },
      extensions: () => [],
    });
    const e = createEditor({ extend: [custom], features: { badge: { size: 2 } } as never });
    expect(e.features.has("badge")).toBe(true);
    expect(() => createEditor({ preset: "nope" as never })).toThrow(/Unknown preset/);
    e.destroy();
  });

  it("doc.content='paragraph' makes a single-block editor (inline profile)", () => {
    const e = createEditor({ preset: "inline", content: build.doc(para("one"), para("two")) });
    expect(e.blocks.list()).toHaveLength(1);
    e.destroy();
  });
});

describe("modes & limits (EC-MOD)", () => {
  it("checkOnly allows only toggling task items; commentOnly allows nothing yet", () => {
    const doc = build.doc(build.tasks([false, build.text("t")]), para("x"));
    const e = createEditor({ content: doc, mode: "checkOnly" });
    const item = e.blocks.list({ type: "taskItem" })[0]?.id as never;
    expect(e.blocks.update(item, { attrs: { checked: true } })).toBe(true);
    expect(e.getText()).toContain("t");
    expect(
      e.blocks.update(e.blocks.list({ type: "paragraph" })[1]?.id as never, { text: "hacked" }),
    ).toBe(false);
    expect(e.getText()).not.toContain("hacked");
    e.setMode("commentOnly");
    expect(e.blocks.update(item, { attrs: { checked: false } })).toBe(false);
    e.destroy();
  });

  it("limits.maxCharacters vetoes growth beyond the limit and nothing else", () => {
    const e = createEditor({ content: build.doc(para("12345")), limits: { maxCharacters: 8 } });
    const id = e.blocks.list()[0]?.id as never;
    expect(e.blocks.update(id, { text: "123456789" })).toBe(false);
    expect(e.blocks.update(id, { text: "1234567" })).toBe(true);
    e.destroy();
  });

  it("mode changes emit events and setContent works regardless of mode (host-initiated)", () => {
    const e = make({ mode: "readOnly" });
    const modes: string[] = [];
    e.on("modeChange", (m) => modes.push(m.mode));
    e.setMode("edit");
    e.setMode("edit");
    expect(modes).toEqual(["edit"]);
    e.setMode("readOnly");
    const r = e.setContent(build.doc(para("loaded")));
    expect(r.ok).toBe(true);
    expect(e.getText()).toBe("loaded");
    expect(e.dirty).toBe(false);
    e.destroy();
  });
});

describe("content IO & helpers", () => {
  it("plain text import/export: paragraphs, soft breaks, CRLF", () => {
    const e = createContentEngine({ preset: "blocks" });
    const json = textToJSON("one\r\ntwo\r\n\r\nthree", e.compiled.schema);
    expect(docToText(e.node(e.normalize(json).json))).toBe("one\ntwo\n\nthree");
    const noBreak = createContentEngine({ preset: "inline" });
    expect(JSON.stringify(textToJSON("a\nb", noBreak.compiled.schema))).toContain('" "');
  });

  it("html import without a DOM is a typed error; text/markdown content must be strings", () => {
    const e = createContentEngine({ preset: "blocks", document: null });
    expect(() => htmlToJSON("<p>x</p>", e.compiled.schema, null)).toThrow(MuharrirError);
    expect(() => e.load({ type: "doc" } as never, "markdown")).toThrow(/must be a string/);
  });

  it("setContent from markdown/html/text and reports issues; invalid JSON strings are typed errors", () => {
    const e = make();
    expect(e.setContent("# Title\n\ntext", { contentType: "markdown" }).ok).toBe(true);
    expect(e.getJSON()["content"]).toHaveLength(2);
    expect(e.setContent("{bad", { contentType: "json" }).ok).toBe(false);
    expect(e.isEmpty()).toBe(false);
    expect(createEditor().isEmpty()).toBe(true);
  });

  it("result/error/json/ids helpers", () => {
    expect(unwrap(ok(3))).toBe(3);
    expect(() => unwrap(err(new MuharrirError("E_INTERNAL", "x")))).toThrow("x");
    expect(toMuharrirError("boom").code).toBe("E_INTERNAL");
    expect(toMuharrirError(new MuharrirError("E_LIMIT", "l")).code).toBe("E_LIMIT");
    expect(() => assertNever("x" as never)).toThrow(/Unhandled/);
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(jsonEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(isBlockId("abcDEF123456")).toBe(true);
    expect(isBlockId("short")).toBe(false);
    expect(asBlockId("abcDEF12345!")).toBeNull();
    const g = createIdGenerator(seededRng(1));
    expect(g()).toMatch(/^[0-9A-Za-z]{12}$/);
    expect(seededRng(5)()).toBe(seededRng(5)());
  });

  it("metrics time() records the last duration", () => {
    const m = createMetrics();
    expect(m.time("x", () => 7)).toBe(7);
    expect(m.snapshot({ blocks: 0, docSize: 0 }).lastTransactionMs).toBeGreaterThanOrEqual(0);
  });

  it("builders produce valid documents for every block type", () => {
    const doc = build.doc(
      build.h(2, build.text("T")),
      build.p(build.text("a", build.marks.bold(), build.marks.link("https://a.dev"))),
      build.ul([build.p(build.text("i"))]),
      build.ol([build.p(build.text("i"))]),
      build.tasks([true, build.text("t")]),
      build.quote(build.p(build.text("q"))),
      build.code("js", "x"),
      build.hr(),
      build.p(build.text("a"), build.br(), build.text("b")),
    );
    const e = createEditor({ content: doc });
    expect(e.diagnostics.diagnose().ok).toBe(true);
    expect(e.blocks.list({ type: "divider" })).toHaveLength(1);
    e.destroy();
  });
});
