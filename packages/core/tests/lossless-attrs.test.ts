// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import { createContentEngine, exportPackage, importPackage } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });

const image = (attrs: JSONObject): JSONObject => ({ type: "image", attrs });
const doc = (...content: JSONObject[]): JSONObject => ({ type: "doc", content });

/** Find the first node of a type anywhere in a JSON tree. */
function find(node: unknown, type: string): JSONObject | null {
  if (!node || typeof node !== "object") return null;
  const n = node as JSONObject;
  if (n["type"] === type) return n;
  for (const child of (n["content"] as unknown[] | undefined) ?? []) {
    const hit = find(child, type);
    if (hit) return hit;
  }
  return null;
}

/** Attributes of a found node (empty when missing, so assertions fail on values, not on a TypeError). */
const attrsOf = (node: JSONObject | null): JSONObject => (node?.["attrs"] ?? {}) as JSONObject;

/** Every lossless path a document can take. */
function roundTrips(json: JSONObject): JSONObject[] {
  const loaded = engine.load(json).json;
  return [
    loaded,
    engine.load(JSON.parse(JSON.stringify(loaded))).json,
    engine.fromHTMLLossless(engine.toHTMLLossless(loaded)).json,
    importPackage(exportPackage({ document: loaded })).document,
  ];
}

describe("EC-LSS-11 · numeric precision of attributes", () => {
  const src = doc(
    image({ src: "https://example.com/a.png", alt: "a", width: 33.333, aspectRatio: 16 / 9 }),
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 2, rowspan: 1, colwidth: [123, 79] },
              content: [{ type: "paragraph" }],
            },
          ],
        },
      ],
    },
  );

  it("keeps the shortest round-trip representation through JSON, HTML-lossless and .muharrir", () => {
    for (const out of roundTrips(src)) {
      const img = find(out, "image");
      expect(attrsOf(img)).toMatchObject({ width: 33.333, aspectRatio: 16 / 9 });
      expect(String(attrsOf(img)["aspectRatio"])).toBe("1.7777777777777777");
      const cell = find(out, "tableCell");
      expect(attrsOf(cell)["colwidth"]).toEqual([123, 79]);
    }
  });

  it("column widths are whole pixels by design: a fractional input is rounded once and then stays fixed", () => {
    const once = engine.load(
      doc({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                attrs: { colspan: 1, rowspan: 1, colwidth: [123.456] },
                content: [{ type: "paragraph" }],
              },
            ],
          },
        ],
      }),
    ).json;
    expect(attrsOf(find(once, "tableCell"))["colwidth"]).toEqual([123]);
    expect(JSON.stringify(engine.canonical(engine.load(once).json))).toBe(
      JSON.stringify(engine.canonical(once)),
    );
  });

  it("out-of-range values are clamped or rejected with an issue, never stored as NaN/Infinity", () => {
    const result = engine.load(
      doc(
        image({
          src: "https://example.com/a.png",
          width: Number.NaN,
          aspectRatio: Number.POSITIVE_INFINITY,
        }),
      ),
    );
    const attrs = find(result.json, "image")?.["attrs"] as JSONObject | undefined;
    expect(Number.isFinite(Number(attrs?.["width"] ?? 0))).toBe(true);
    expect(Number.isFinite(Number(attrs?.["aspectRatio"] ?? 0))).toBe(true);
  });
});

describe("EC-LSS-12 · date and time fidelity", () => {
  const dateNode = (value: string): JSONObject => ({ type: "date", attrs: { value } });
  const src = doc({
    type: "paragraph",
    content: [
      dateNode("2024-02-29"),
      { type: "text", text: " " },
      dateNode("2024-03-10T23:30:00+03:00"),
      { type: "text", text: " " },
      dateNode("2024-03-10T23:30:00.000Z"),
    ],
  });

  it("stores the value verbatim: date-only stays date-only and offsets are never shifted", () => {
    for (const out of roundTrips(src)) {
      const values = (out["content"] as JSONObject[])
        .flatMap((p) => (p["content"] as JSONObject[]) ?? [])
        .filter((n) => n["type"] === "date")
        .map((n) => (n["attrs"] as JSONObject)["value"]);
      expect(values).toEqual([
        "2024-02-29",
        "2024-03-10T23:30:00+03:00",
        "2024-03-10T23:30:00.000Z",
      ]);
    }
  });

  it("an invalid calendar date is kept verbatim rather than silently corrected", () => {
    const out = engine.load(doc({ type: "paragraph", content: [dateNode("2024-02-30")] })).json;
    const attrs = find(out, "date")?.["attrs"] as JSONObject | undefined;
    expect(attrs?.["value"]).toBe("2024-02-30");
  });
});
