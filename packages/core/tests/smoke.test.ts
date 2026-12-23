import { describe, expect, it } from "vitest";
import { createContentEngine } from "../src/index.ts";

describe("smoke", () => {
  it("round trips basic doc through html/markdown", () => {
    const e = createContentEngine({ preset: "blocks" });
    const loaded = e.load({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Hi" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "a ", marks: [{ type: "bold" }] },
            {
              type: "text",
              text: "link",
              marks: [{ type: "link", attrs: { href: "https://x.dev" } }],
            },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }],
            },
          ],
        },
      ],
    });
    console.log(JSON.stringify(loaded.issues));
    console.log(JSON.stringify(e.compact(loaded.json)));
    console.log(e.toHTML(loaded.json));
    console.log(JSON.stringify(e.toMarkdown(loaded.json)));
    console.log(JSON.stringify(e.toText(loaded.json)));
    expect(loaded.status).toBe("current");
  });
  it("markdown import", () => {
    const e = createContentEngine({ preset: "blocks" });
    const l = e.load(
      "# Title\n\nSome **bold** text and [l](https://a.b)\n\n- a\n- b\n\n1. x\n2. y\n\n- [ ] t\n- [x] d\n\n> q\n\n```js\ncode\n```\n\n---\n",
      "markdown",
    );
    console.log(JSON.stringify(l.issues));
    console.log(JSON.stringify(e.compact(l.json)));
  });
});
