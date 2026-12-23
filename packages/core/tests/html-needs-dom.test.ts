// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createContentEngine } from "../src/index.ts";

describe("reading HTML without a DOM", () => {
  it("the error names the option that solves it", () => {
    const engine = createContentEngine({ preset: "blocks", document: null });
    expect(() => engine.load("<p>Hi</p>", "html")).toThrow(
      "HTML import needs a DOM: pass the `document` option",
    );
    // The option of that name works.
    const { json } = createContentEngine({ preset: "blocks", document }).load("<p>Hi</p>", "html");
    expect(engine.toText(json)).toBe("Hi");
  });
});
