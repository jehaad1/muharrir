import { describe, expect, it } from "vitest";
import { examplesOf, snippetsOf } from "../src/check-snippets.ts";

const guide = (...lines: string[]): string => lines.join("\n");

describe("the code of the guides", () => {
  it("takes ts and tsx blocks with the line their code starts on, and nothing else", () => {
    const { snippets } = snippetsOf(
      "a.md",
      guide(
        "# A",
        "```sh",
        "npm i",
        "```",
        "",
        "```ts",
        "const a = 1;",
        "```",
        "```tsx",
        "<b />",
        "```",
      ),
    );
    expect(snippets.map((s) => [s.line, s.code.split("\n")[0]])).toEqual([
      [7, "const a = 1;"],
      [10, "<b />"],
    ]);
  });

  it("adds what belongs to the reader's app below the code, unless the block has it itself", () => {
    const { snippets } = snippetsOf(
      "a.md",
      guide(
        "<!-- host:",
        'import type { Doc } from "x";',
        "declare const doc: Doc;",
        "declare const save: () => void;",
        "-->",
        "```ts",
        'import { save } from "./mine";',
        "save(doc);",
        "```",
      ),
    );
    const code = snippets[0]?.code ?? "";
    expect(code.startsWith('import { save } from "./mine";\nsave(doc);\n')).toBe(true);
    expect(code).toContain("declare const doc: Doc;");
    expect(code).toContain('import type { Doc } from "x";');
    expect(code).not.toContain("declare const save");
  });

  it("leaves a block out only with a reason, and only that one", () => {
    const found = snippetsOf(
      "a.md",
      guide(
        "<!-- snippet-skip: another tool's file -->",
        "```ts",
        "?",
        "```",
        "```ts",
        "1;",
        "```",
      ),
    );
    expect(found.skipped).toBe(1);
    expect(found.snippets).toHaveLength(1);
    expect(snippetsOf("a.md", guide("<!-- snippet-skip: -->", "```ts", "?", "```")).skipped).toBe(
      0,
    );
  });

  it("refuses a host line it cannot read instead of losing it", () => {
    expect(() => snippetsOf("a.md", "<!-- host: what is this -->")).toThrow(/a\.md:1/);
  });
});

describe("examples in the source", () => {
  const source = (code: string) =>
    `/**\n * Text.\n * @example\n * \`\`\`tsx\n${code}\n * \`\`\`\n */\nexport const x = 1;\n`;
  it("takes an example with its imports, at its line, and lends it the editor", () => {
    const [found] = examplesOf(
      "a.ts",
      source(' * import { x } from "@muharrir/core";\n *\n * x(editor);'),
    );
    expect(found?.line).toBe(5);
    expect(found?.code).toMatch(/^import \{ x \} from "@muharrir\/core";\n\nx\(editor\);\n/);
    expect(found?.code).toContain("declare const editor:");
  });
  it("lends nothing the example declares itself, and leaves out a fragment", () => {
    const own = examplesOf("a.ts", source(' * import "a";\n * const editor = 1;'));
    expect(own[0]?.code).not.toContain("declare const editor:");
    expect(examplesOf("a.ts", source(" * <Editor />"))).toEqual([]);
  });
});
