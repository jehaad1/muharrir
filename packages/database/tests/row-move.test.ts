import { describe, expect, it } from "vitest";
import type { Row } from "../src/model.ts";
import { planRowMove } from "../src/view/row-move.ts";

const rows = (...ids: string[]): Row[] =>
  ids.map((id, i) => ({ id, order: i, values: {}, createdAt: 0, updatedAt: 0 }));

describe("EC-DBX-32 · planRowMove (drop gaps of the list-like views)", () => {
  const list = rows("a", "b", "c", "d");
  it("moves down to a gap and remembers the old neighbor", () => {
    expect(planRowMove(list, 0, 3)).toEqual({ at: { before: "d" }, previous: { before: "b" } });
  });
  it("moves up", () => {
    expect(planRowMove(list, 3, 1)).toEqual({ at: { before: "b" }, previous: { after: "c" } });
  });
  it("dropping after the last row uses `after`", () => {
    expect(planRowMove(list, 0, 4)).toEqual({ at: { after: "d" }, previous: { before: "b" } });
  });
  it("dropping next to itself changes nothing", () => {
    expect(planRowMove(list, 1, 1).at).toBeNull();
    expect(planRowMove(list, 1, 2).at).toBeNull();
  });
  it("a single row has nowhere to go", () => {
    expect(planRowMove(rows("a"), 0, 1).at).toBeNull();
  });
});
