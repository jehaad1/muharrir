import { describe, expect, it } from "vitest";
import { createContentEngine } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const p = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const load = (...content: object[]) => engine.load({ type: "doc", content } as never);

describe("loading a part of a block that stands alone", () => {
  it.each([
    ["column", { type: "column", content: [p("inside")] }],
    ["toggleSummary", { type: "toggleSummary", content: [{ type: "text", text: "inside" }] }],
    ["tableCell", { type: "tableCell", content: [p("inside")] }],
    ["listItem", { type: "listItem", content: [p("inside")] }],
  ])("%s gets the block it belongs to, and the rest of the document stays", (_name, stray) => {
    const { json, issues } = load(p("before"), stray, p("after"));
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(() => engine.node(json).check()).not.toThrow();
    expect(engine.toText(json).split(/\n+/)).toEqual(["before", "inside", "after"]);
  });
});
