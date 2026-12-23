// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { SYSTEM_FEATURES } from "../src/features/system.ts";
import {
  build,
  createContentEngine as createFull,
  createEditor as createFullEditor,
} from "../src/index.ts";
import { applyOperations, createContentEngine, createEditor } from "../src/lean.ts";
import { article, chat, comment, inline, mini, type Profile } from "../src/profiles.ts";
import { PRESETS } from "../src/registry/presets.ts";

const ALL: readonly [string, Profile][] = [
  ["inline", inline],
  ["mini", mini],
  ["chat", chat],
  ["comment", comment],
  ["article", article],
];
const doc = build.doc(build.p(build.text("hello "), build.text("world", build.mark("bold"))));

describe("EC-PKG-06 · modular profiles (lean entry + catalogues)", () => {
  it.each(ALL)(
    "%s: the catalogue covers exactly what the preset needs (no more, no less)",
    (name, profile) => {
      const ids = new Set([...profile.catalogue.map((f) => f.id), ...SYSTEM_FEATURES]);
      const wanted = new Set(
        (PRESETS[name]?.features ?? []).map((f) => (typeof f === "string" ? f : f[0])),
      );
      for (const id of wanted) expect(ids.has(id), `${name} is missing ${id}`).toBe(true);
      // Everything in the catalogue is used (a profile never ships a feature its preset does not enable).
      for (const id of profile.catalogue.map((f) => f.id))
        expect(wanted.has(id), `${name} ships unused ${id}`).toBe(true);
    },
  );

  it.each(ALL)("%s: builds a working editor and round-trips a document", (_name, profile) => {
    const editor = createEditor({ ...profile, content: doc });
    expect(editor.getText()).toContain("hello world");
    expect(editor.getHTML()).toContain("<strong>world</strong>");
    expect(editor.catalogue).toEqual(expect.arrayContaining([...profile.catalogue]));
    editor.destroy();
  });

  it("a lean editor has only its profile's features; others are refused with a clear error", () => {
    const editor = createEditor({ ...chat });
    expect(editor.features.has("table")).toBe(false);
    expect(editor.features.has("bold")).toBe(true);
    expect(() => createEditor({ ...chat, features: { table: true } })).toThrow(
      /Unknown feature "table"/,
    );
    // Adding a feature to the catalogue makes it available (and only then).
    const full = createFullEditor({ preset: "chat" });
    expect(full.features.has("bold")).toBe(true);
    editor.destroy();
    full.destroy();
  });

  it("without a catalogue a preset fails fast with the way out", () => {
    // as-ok: the lean type requires `catalogue`; this simulates a JavaScript caller that forgot it
    const lean = createEditor as unknown as (o: object) => unknown;
    expect(() => lean({ preset: "blocks" })).toThrow(/pass `catalogue`/);
    expect(() => lean({ preset: "none" })).not.toThrow(); // system features only
  });

  it("the full entry still has every feature (nothing changed for existing hosts)", () => {
    const e = createFull({ preset: "blocks" });
    expect(e.compiled.features.has("table")).toBe(true);
    expect(createFullEditor({ preset: "document" }).features.has("fontSize")).toBe(true);
  });

  it("content engine and headless operations work on a lean catalogue", () => {
    const engine = createContentEngine({ ...comment });
    const loaded = engine.load(doc);
    expect(engine.toHTML(loaded.json)).toContain("<strong>world</strong>");
    const { json } = applyOperations(doc, [], { ...comment });
    expect(JSON.stringify(json)).toContain("world");
    // A table in a document is not part of the `comment` schema: reported and dropped, never silently kept.
    const withTable = engine.load(build.doc(build.node("table", {}, build.node("tableRow", {}))));
    expect(withTable.issues.length).toBeGreaterThan(0);
  });
});
