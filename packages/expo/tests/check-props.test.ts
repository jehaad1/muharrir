import { describe, expect, it } from "vitest";
import { checkDomProps } from "../src/index.ts";

describe("EC-EXP-01 · what may cross the bridge", () => {
  it("accepts JSON props and the named native actions", () => {
    expect(
      checkDomProps({
        preset: "blocks",
        content: { type: "doc", content: [{ type: "paragraph" }] },
        safeArea: { top: 47, right: 0, bottom: 34, left: 0 },
        onChange: async () => undefined,
        signUpload: async () => ({ url: "x", publicUrl: "y" }),
        optional: undefined,
      }),
    ).toEqual([]);
  });

  it("names every offending path and kind", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic["self"] = cyclic;
    const problems = checkDomProps({
      content: new Date(),
      features: { callback: () => 1 },
      onSomethingElse: () => undefined,
      list: [1, undefined, Number.NaN],
      cyclic,
      big: 10n,
      file: new Map(),
    });
    const key = (p: { path: string; kind: string }): string => `${p.path}:${p.kind}`;
    expect(problems.map(key).sort()).toEqual(
      [
        "props.content:class-instance",
        "props.features.callback:function",
        "props.onSomethingElse:function",
        "props.list[1]:undefined-in-array",
        "props.list[2]:non-finite-number",
        "props.cyclic.self:cyclic",
        "props.big:bigint",
        "props.file:class-instance",
      ].sort(),
    );
  });

  it("treats a shared (non-cyclic) reference as fine", () => {
    const shared = { a: 1 };
    expect(checkDomProps({ x: shared, y: shared })).toEqual([]);
  });
});
