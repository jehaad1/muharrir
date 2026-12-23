// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type JSONObject,
  type NoticeEvent,
} from "../src/index.ts";

const FIXTURES = resolve(import.meta.dirname, "../../../fixtures");
const read = (path: string): string => readFileSync(resolve(FIXTURES, path), "utf8");
/** Indented JSON without the random block ids. */
const golden = (value: unknown): string =>
  `${JSON.stringify(value, (key, v: unknown) => (key === "id" ? undefined : v), 2)}\n`;

afterEach(() => document.body.replaceChildren());

/**
 * What an import makes of real clipboard and file content, committed under `fixtures/clipboard/golden/`: the document and what
 * was reported. A change shows up as a diff to review; accept it with `npx vitest run import-golden -u`.
 */
describe("EC-LSS-17 · golden corpus of imports from other apps", () => {
  for (const source of ["google-docs", "word", "outlook", "notion", "excel", "sheets", "web"])
    it(`pasted from ${source}`, async () => {
      const el = document.createElement("div");
      document.body.append(el);
      const editor = createEditor({ preset: "blocks", content: build.doc(build.p()) });
      editor.mount(el);
      try {
        const notices: string[] = [];
        editor.on("notice", (n: NoticeEvent) => notices.push(n.code));
        expect(
          await editor.clipboard.paste({ html: read(`clipboard/${source}.html`) }),
        ).toBeTruthy();
        expect(editor.diagnostics.diagnose().ok).toBe(true);
        const out = golden({ notices, content: editor.getJSON()["content"] });
        await expect(out).toMatchFileSnapshot(`${FIXTURES}/clipboard/golden/${source}.json`);
      } finally {
        editor.destroy();
      }
    });

  it("an Obsidian note", async () => {
    const engine = createContentEngine({ preset: "blocks" });
    const { json, issues } = engine.load(read("markdown/obsidian.md"), "markdown");
    const reported = issues.map(({ severity, code, message }) => ({ severity, code, message }));
    const out = golden({ issues: reported, content: (json as JSONObject)["content"] });
    await expect(out).toMatchFileSnapshot(`${FIXTURES}/clipboard/golden/obsidian.json`);
    // Every word of the note is somewhere in the document.
    const text = JSON.stringify(json);
    for (const word of read("markdown/obsidian.md").match(/[\p{L}\p{N}]{4,}/gu) ?? [])
      expect(text).toContain(word);
  });
});
