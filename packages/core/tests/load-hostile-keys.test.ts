// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { build, createContentEngine } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const NAMES = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "prototype"];

describe("EC-LOD-07 · prototype-named keys and types never crash the loader or pollute anything", () => {
  it("attribute keys named like Object.prototype members are dropped as unknown attributes", () => {
    for (const name of NAMES) {
      const raw = `{"type":"doc","content":[{"type":"paragraph","attrs":{"${name}":{"polluted":1},"textAlign":"center"},"content":[{"type":"text","text":"p"}]}]}`;
      const result = engine.load(JSON.parse(raw));
      const para = (result.json["content"] as { attrs: Record<string, unknown> }[])[0];
      expect(para?.attrs["textAlign"], name).toBe("center");
      expect(Object.hasOwn(para?.attrs ?? {}, name), name).toBe(false);
      expect(result.issues.map((i) => i.code)).toContain("unknown-attr");
    }
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("node and mark types named like Object.prototype members are unknown, not looked up on the prototype", () => {
    for (const name of NAMES) {
      const node = engine.load(
        build.doc({ type: name, content: [build.p(build.text("kept"))] } as never),
      );
      expect(
        node.issues.map((i) => i.code),
        name,
      ).toContain("unknown-node");
      expect(JSON.stringify(node.json)).toContain("kept");
      const mark = engine.load(
        build.doc(build.p({ type: "text", text: "m", marks: [{ type: name }] } as never)),
      );
      expect(
        mark.issues.map((i) => i.code),
        name,
      ).toContain("unknown-mark");
      expect(JSON.stringify(mark.json)).toContain('"m"');
    }
  });

  it("the same inputs through the HTML and Markdown paths never throw", () => {
    expect(() =>
      engine.load('<p data-id="__proto__" style="constructor:1">x</p>', "html"),
    ).not.toThrow();
    expect(() => engine.load("# __proto__\n\n**constructor**", "markdown")).not.toThrow();
  });
});
