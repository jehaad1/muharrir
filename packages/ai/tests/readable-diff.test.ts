import { diffText } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { readableDiff } from "../src/ui/readable-diff.ts";

const read = (before: string, after: string): string =>
  readableDiff(diffText(before, after))
    .map((o) => (o.op === "equal" ? o.text : o.op === "delete" ? `[-${o.text}-]` : `[+${o.text}+]`))
    .join("");

describe("EC-AI-05 · a comparison people can read", () => {
  it("shows a small change in its place", () => {
    expect(read("The cat sat on the mat.", "The dog sat on the mat.")).toBe(
      "The [-cat-][+dog+] sat on the mat.",
    );
  });
  it("shows the old text and then the new one when little of it stays", () => {
    expect(
      read(
        "Select this sentence and press Ctrl+J to rewrite it.",
        "A clearer version of the text.",
      ),
    ).toBe(
      "[-Select this sentence and press Ctrl+J to rewrite it.-][+A clearer version of the text.+]",
    );
  });
  it("does not let a word both happen to have break up a phrase", () => {
    expect(
      read(
        "We will meet on Sunday at nine in the main office with everyone.",
        "We will meet on Monday at ten in the main office with everyone.",
      ),
    ).toBe("We will meet on [-Sunday at nine-][+Monday at ten+] in the main office with everyone.");
  });
  it("keeps both texts whole, whatever is grouped", () => {
    const pairs = [
      ["", "new"],
      ["old", ""],
      ["قابل سارة الساعة التاسعة صباحا في المكتب", "قابل نورة الساعة العاشرة صباحا في المكتب"],
      ["a b c d e f g", "a x c y e f g"],
    ] as const;
    for (const [before, after] of pairs) {
      const ops = readableDiff(diffText(before, after));
      const side = (skip: string): string =>
        ops
          .filter((o) => o.op !== skip)
          .map((o) => o.text)
          .join("");
      expect(side("insert")).toBe(before);
      expect(side("delete")).toBe(after);
    }
  });
});
