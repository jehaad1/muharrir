// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  importBlockNote,
  type JSONObject,
  type MuharrirEditor,
  migrateDoc,
} from "../src/index.ts";

const importers = { blocknote: importBlockNote };
const engine = createContentEngine({ preset: "blocks", importers });
const blocks = (json: JSONObject): JSONObject[] => json["content"] as JSONObject[];
const text = (s: string, styles: Record<string, unknown> = {}): JSONObject =>
  ({ type: "text", text: s, styles }) as JSONObject;
const codes = (r: { issues: readonly { code: string }[] }): string[] => r.issues.map((i) => i.code);
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
});

describe("EC-LOD-08 · legacy BlockNote JSON is imported on request, never guessed", () => {
  const legacy = [
    {
      id: "6d2f5a1e-0000-4000-8000-000000000001",
      type: "heading",
      props: { level: 2, textAlignment: "center", textColor: "red" },
      content: [text("Title", { bold: true })],
      children: [],
    },
    {
      id: "6d2f5a1e-0000-4000-8000-000000000002",
      type: "bulletListItem",
      props: {},
      content: [text("one")],
      children: [{ type: "bulletListItem", props: {}, content: [text("nested")], children: [] }],
    },
    { type: "bulletListItem", props: {}, content: [text("two")], children: [] },
    { type: "checkListItem", props: { checked: true }, content: [text("done")], children: [] },
    {
      type: "paragraph",
      props: {},
      content: [
        text("a ", { italic: true, textColor: "blue", backgroundColor: "yellow" }),
        { type: "link", href: "https://example.com", content: [text("link", { bold: true })] },
      ],
      children: [{ type: "paragraph", props: {}, content: [text("child")], children: [] }],
    },
    { type: "codeBlock", props: { language: "ts" }, content: [text("const x = 1")], children: [] },
    {
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        rows: [{ cells: [[text("a")], [text("b")]] }, { cells: [[text("1")], [text("2")]] }],
      },
      children: [],
    },
    {
      type: "image",
      props: { url: "https://example.com/a.png", caption: "A picture", previewWidth: 300 },
      children: [],
    },
    { type: "mystery", props: {}, content: [text("kept text")], children: [] },
  ];

  it("maps blocks, lists (grouped, nested), styles, links, tables, code and media", () => {
    const r = engine.load(legacy, "blocknote");
    const top = blocks(r.json);
    expect(top.map((b) => b["type"])).toEqual([
      "heading",
      "bulletList",
      "taskList",
      "paragraph",
      "paragraph", // the child, one indent level deeper
      "codeBlock",
      "table",
      "image",
      "paragraph",
    ]);
    const heading = top[0] as JSONObject;
    expect((heading["attrs"] as JSONObject)["level"]).toBe(2);
    expect((heading["attrs"] as JSONObject)["textAlign"]).toBe("center");
    expect((heading["attrs"] as JSONObject)["textColor"]).toBe("red");
    const list = blocks(top[1] as JSONObject);
    expect(list).toHaveLength(2); // two consecutive bullet items share one list
    expect(JSON.stringify(list[0])).toContain("nested");
    expect(JSON.stringify(top[2])).toContain('"checked":true');
    const para = JSON.stringify(top[3]);
    expect(para).toContain('"type":"italic"');
    expect(para).toContain('"type":"textColor"');
    expect(para).toContain('"type":"highlight"');
    expect(para).toContain("https://example.com");
    expect(((top[4] as JSONObject)["attrs"] as JSONObject)["indent"]).toBe(1);
    expect(JSON.stringify(top[6])).toContain("tableCell");
    expect(JSON.stringify(top[7])).toContain("https://example.com/a.png");
    expect(JSON.stringify(top[8])).toContain("kept text");
  });

  it("reports what it could not carry (nothing is silent)", () => {
    const r = engine.load(legacy, "blocknote");
    expect(codes(r)).toEqual(
      expect.arrayContaining([
        "blocknote-unknown-block",
        "blocknote-children-flattened",
        "blocknote-prop-dropped",
        "blocknote-ids-reassigned",
      ]),
    );
  });

  it("ids are re-minted; the result is a valid, normalized Muharrir document", () => {
    const r = engine.load(legacy, "blocknote");
    const ids = JSON.stringify(r.json).match(/"id":"([^"]+)"/g) ?? [];
    expect(ids.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.json)).not.toContain("6d2f5a1e");
    expect(engine.load(r.json).issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("is never auto-detected: the same array loaded as JSON is `not-a-document`", () => {
    expect(codes(engine.load(legacy as never))).toContain("not-a-document");
  });

  it("accepts a JSON string, rejects non-arrays with an error value, and opens in an editor", () => {
    const fromString = engine.load(JSON.stringify(legacy), "blocknote");
    expect(blocks(fromString.json).length).toBeGreaterThan(5);
    expect(codes(engine.load({ not: "an array" } as never, "blocknote"))).toContain(
      "not-blocknote",
    );
    expect(() => engine.load("{", "blocknote")).toThrow(/valid JSON/);
    const ed = createEditor({
      preset: "blocks",
      content: legacy,
      contentType: "blocknote",
      importers,
    });
    open.push(ed);
    expect(ed.getText()).toContain("kept text");
    const set = ed.setContent([{ type: "paragraph", content: [text("again")] }], {
      contentType: "blocknote",
    });
    expect(set.ok).toBe(true);
    expect(ed.getText()).toBe("again");
  });

  it("the lean entry ships no importer: it says so, and `importers` opts in", async () => {
    const { createContentEngine: lean } = await import("../src/lean.ts");
    const { profiles } = { profiles: await import("../src/profiles.ts") };
    const bare = lean({ ...profiles.comment, catalogue: profiles.comment.catalogue });
    expect(() => bare.load(legacy, "blocknote")).toThrow(/BlockNote importer/);
    const withImporter = lean({
      ...profiles.comment,
      catalogue: profiles.comment.catalogue,
      importers: { blocknote: importBlockNote },
    });
    expect(blocks(withImporter.load(legacy, "blocknote").json).length).toBeGreaterThan(3);
  });

  it("hostile legacy input (cycles of unknowns, scripts in urls, huge levels) never throws", () => {
    const r = importBlockNote([
      null,
      7,
      { type: "image", props: { url: "javascript:alert(1)" } },
      { type: "heading", props: { level: 99 }, content: "plain string" },
      {
        type: "paragraph",
        content: [{ type: "link", href: "javascript:x", content: [text("l")] }],
      },
    ]);
    const loaded = engine.load(r.json);
    expect(JSON.stringify(loaded.json)).not.toContain("javascript:");
    expect(codes(r)).toContain("blocknote-invalid-block");
  });
});

describe("EC-LOD-08 · the legacy converter is opt-in", () => {
  it("without importers a blocknote load is refused with the way out (the converter is not in every bundle)", () => {
    const plain = createContentEngine({ preset: "blocks" });
    let failure: unknown;
    try {
      plain.load([{ type: "paragraph", content: [text("x")] }], "blocknote");
    } catch (e) {
      failure = e;
    }
    expect(failure).toMatchObject({ code: "E_UNSUPPORTED" });
    expect(String((failure as { details?: { hint?: string } }).details?.["hint"])).toContain(
      "importers: { blocknote: importBlockNote }",
    );
  });
});

describe("EC-LOD-09 · a migration that throws is isolated", () => {
  const v0 = { type: "doc", attrs: { schemaVersion: 0 }, content: [build.p(build.text("legacy"))] };
  const failing = createContentEngine({
    preset: "blocks",
    migrations: {
      0: () => {
        throw new Error("boom");
      },
    },
  });

  it("migrateDoc returns the original JSON untouched with an error and status `failed`", () => {
    const r = migrateDoc(v0 as JSONObject, {
      migrations: {
        0: () => {
          throw new Error("boom");
        },
      },
    });
    expect(r.status).toBe("failed");
    expect(r.json).toBe(v0);
    expect(r.issues[0]).toMatchObject({ severity: "error", code: "migration-failed" });
    expect(r.issues[0]?.message).toContain("boom");
  });

  it("the editor opens the original content read-only and reports the error; nothing is overwritten", () => {
    const loaded = failing.load(v0 as JSONObject);
    expect(loaded.status).toBe("failed");
    expect(codes(loaded)).toContain("migration-failed");
    let reported: readonly { code: string }[] = [];
    const ed = createEditor({
      preset: "blocks",
      content: v0 as JSONObject,
      migrations: {
        0: () => {
          throw new Error("boom");
        },
      },
      onLoadIssues: (issues) => {
        reported = issues;
      },
    });
    open.push(ed);
    expect(ed.mode).toBe("readOnly");
    expect(ed.isEditable).toBe(false);
    expect(ed.getText()).toBe("legacy");
    expect(reported.map((i) => i.code)).toContain("migration-failed");
    expect(ed.commands.insertText("x")).toBe(false);
    expect(ed.getText()).toBe("legacy");
  });

  it("a healthy custom migration still runs and replaces the built-in one", () => {
    const custom = createContentEngine({
      preset: "blocks",
      migrations: {
        0: (d) => ({ ...d, attrs: { schemaVersion: 1 }, content: [build.p(build.text("custom"))] }),
      },
    });
    const r = custom.load(v0 as JSONObject);
    expect(r.status).toBe("migrated");
    expect(JSON.stringify(r.json)).toContain("custom");
  });
});
