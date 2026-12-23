import { createContentEngine, type JSONObject } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { autoClose, createMarkdownPreview } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const parse = (md: string): readonly JSONObject[] => {
  const content = engine.load(md, "markdown").json["content"];
  return Array.isArray(content) ? (content as JSONObject[]) : [];
};
/** Block structure without ids (they are random per parse). */
const shape = (blocks: readonly JSONObject[]): string =>
  JSON.stringify(blocks, (k, v) => (k === "id" ? undefined : v));

const SAMPLE = [
  "# Weekly summary",
  "",
  "This week we **shipped** the _new_ editor, fixed `three` bugs and wrote [the docs](https://example.com/docs).",
  "",
  "- first item with *emphasis*",
  "- second item",
  "",
  "```ts",
  "const x = 1; // **not bold** here",
  "```",
  "",
  "> a quote ~~struck~~",
  "",
  "| a | b |",
  "| - | - |",
  "| 1 | 2 |",
  "",
  "مرحباً بالعالم — **نص عريض** وبعض النص.",
  "",
].join("\n");

describe("autoClose (preview only)", () => {
  it("closes an open fence, code span, bold, italic, strike and a half-typed link", () => {
    expect(autoClose("```ts\nlet a = 1")).toBe("```ts\nlet a = 1\n```");
    expect(autoClose("use `code")).toBe("use `code`");
    expect(autoClose("this is **bol")).toBe("this is **bol**");
    expect(autoClose("this is *ita")).toBe("this is *ita*");
    expect(autoClose("this is ~~str")).toBe("this is ~~str~~");
    expect(autoClose("see [docs](https://exa")).toBe("see [docs](https://exa)");
  });
  it("leaves finished text and markers inside code or lists alone", () => {
    expect(autoClose("**done** and `code`")).toBe("**done** and `code`");
    expect(autoClose("* item one\n* item two")).toBe("* item one\n* item two");
    expect(autoClose("```\n**not bold\n```\n")).toBe("```\n**not bold\n```\n");
    expect(autoClose("snake_case_name stays")).toBe("snake_case_name stays");
    expect(autoClose("2 * 3")).toBe("2 * 3");
  });
});

describe("EC-AI-02 EC-AIX-11 streaming markdown preview", () => {
  it("every prefix of a document previews without throwing", () => {
    const preview = createMarkdownPreview({ parse });
    for (let i = 1; i <= SAMPLE.length; i++) {
      const p = createMarkdownPreview({ parse });
      expect(() => p.push(SAMPLE.slice(0, i))).not.toThrow();
    }
    void preview;
  });

  it("any chunking of the same stream gives the same preview and the same final blocks", () => {
    const reference = createMarkdownPreview({ parse });
    reference.push(SAMPLE);
    const expectedFinal = shape(parse(SAMPLE));
    for (let seed = 1; seed <= 60; seed++) {
      const p = createMarkdownPreview({ parse });
      let at = 0;
      let n = seed;
      while (at < SAMPLE.length) {
        n = (n * 48271) % 2147483647;
        const size = 1 + (n % 23);
        p.push(SAMPLE.slice(at, at + size));
        at += size;
      }
      expect(shape(p.state().blocks)).toBe(shape(reference.state().blocks));
      expect(shape(p.finish())).toBe(expectedFinal);
    }
  }, 30_000); // 60 full re-parses: generous under a parallel `npm run check`

  it("finish() equals a one-shot import exactly (no auto-closing in the committed text)", () => {
    const text = "# T\n\nhalf **bold";
    const p = createMarkdownPreview({ parse });
    p.push(text);
    expect(shape(p.finish())).toBe(shape(parse(text)));
    // …while the preview shows it closed
    expect(JSON.stringify(p.state().blocks)).toContain('"bold"');
  });

  it("completed blocks stay stable while the tail grows (render them once)", () => {
    const p = createMarkdownPreview({ parse });
    let previous: string[] = [];
    let checked = 0;
    for (let i = 1; i <= SAMPLE.length; i += 3) {
      const s = p.push(SAMPLE.slice(i - 3 < 0 ? 0 : i - 3, i));
      void s;
    }
    const full = createMarkdownPreview({ parse });
    for (const ch of SAMPLE) {
      const s = full.push(ch);
      const keys = s.blocks.slice(0, s.stable).map((b) => shape([b]));
      // Whatever was declared stable before must still be the leading blocks now (only paragraphs/headings/fences in this sample).
      for (let j = 0; j < previous.length && j < keys.length; j++) {
        if (previous[j] !== keys[j])
          throw new Error(`block ${j} changed after being stable at char ${checked}`);
      }
      previous = keys;
      checked++;
    }
    expect(previous.length).toBeGreaterThan(3);
  });

  it("an unclosed fence is a code block in the preview and a normal one after the closing fence arrives", () => {
    const p = createMarkdownPreview({ parse });
    p.push("```ts\nconst a = 1;\n");
    expect(p.state().blocks[0]?.["type"]).toBe("codeBlock");
    p.push("```\n\nafter");
    expect(p.state().blocks.map((b) => b["type"])).toEqual(["codeBlock", "paragraph"]);
  });

  it("a parser that throws keeps the previous frame instead of breaking the stream", () => {
    let calls = 0;
    const p = createMarkdownPreview({
      parse: (md) => {
        calls++;
        if (calls === 2) throw new Error("boom");
        return parse(md);
      },
    });
    const first = p.push("# One\n\n");
    const second = p.push("more");
    expect(second.blocks).toEqual(first.blocks);
    expect(second.text).toBe("# One\n\nmore");
    expect(p.push("!").blocks.length).toBeGreaterThan(0);
  });
});
