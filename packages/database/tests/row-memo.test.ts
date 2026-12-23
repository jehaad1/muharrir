import { describe, expect, it } from "vitest";
import { sameForRow } from "../src/ui/table/row-memo.ts";
import type { ValueContext } from "../src/values.ts";
import { CTX } from "./fixtures.ts";

const ctx = (cells: Record<string, unknown>, more: Partial<ValueContext> = {}): ValueContext =>
  ({ ...CTX, computed: new Map([["r1", cells]]), ...more }) as ValueContext; // as-ok: test values

describe("a table row renders again only for what it shows", () => {
  it("not when the next page computed the same formula values again", () => {
    expect(sameForRow(ctx({ f: 6 }), ctx({ f: 6 }), "r1")).toBe(true);
    const other = ctx({ f: 6 });
    (other.computed as Map<string, unknown>).set("r2", { f: 1 });
    expect(sameForRow(ctx({ f: 6 }), other, "r1")).toBe(true);
  });
  it("when its own value, the language, the clock or the linked titles changed", () => {
    expect(sameForRow(ctx({ f: 6 }), ctx({ f: 7 }), "r1")).toBe(false);
    expect(sameForRow(ctx({ f: 6 }), ctx({}), "r1")).toBe(false);
    expect(sameForRow(ctx({ f: 6 }), ctx({ f: 6 }, { locale: "ar" }), "r1")).toBe(false);
    expect(sameForRow(ctx({ f: 6 }), ctx({ f: 6 }, { now: CTX.now + 60_000 }), "r1")).toBe(false);
    const titleOf = (): string | null => "A";
    expect(sameForRow(ctx({}), ctx({}, { titleOf }), "r1")).toBe(false);
  });
});
