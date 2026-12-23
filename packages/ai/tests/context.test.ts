// @vitest-environment jsdom
import { build, createEditor, type MuharrirEditor } from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildContext, DATA_NOT_INSTRUCTIONS } from "../src/index.ts";

const T = build.text;
const made: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function make(blocks = 40): MuharrirEditor {
  const content = build.doc(
    build.h(1, T("Quarterly plan")),
    ...Array.from({ length: blocks }, (_, i) =>
      i % 10 === 0
        ? build.h(2, T(`Section ${i / 10}`))
        : build.p(T(`Paragraph number ${i} with some filler text to take up budget.`)),
    ),
  );
  const e = createEditor({ preset: "blocks", content });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  return e;
}
const textPos = (e: MuharrirEditor, needle: string): number => {
  let found = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (n.isText && found < 0 && (n.text ?? "").includes(needle))
      found = pos + (n.text ?? "").indexOf(needle);
    return found < 0;
  });
  return found;
};

describe("EC-AIX-12 context builder", () => {
  it("serializes blocks as Markdown with id markers, delimited as data, with the manifest and the injection rule", () => {
    const e = make(5);
    const ctx = buildContext(e, { feature: "menu" });
    expect(ctx.document.startsWith("<document>")).toBe(true);
    expect(ctx.document).toMatch(/<!--id:[A-Za-z0-9]{12}-->\n# Quarterly plan/);
    expect(ctx.system).toContain(DATA_NOT_INSTRUCTIONS);
    expect(ctx.system).toContain("Page title: Quarterly plan");
    expect(ctx.system.toLowerCase()).toContain("heading"); // the manifest of enabled features
    expect(ctx.outline).toContain("Section 0");
    expect(ctx.truncated).toBe(false);
  });

  it("a disabled feature is not offered to the model", () => {
    const e = createEditor({ preset: "article", features: { callout: false } });
    made.push(e);
    expect(buildContext(e, { feature: "menu" }).system).not.toContain("callout");
  });

  it("windows around the caret within the budget and marks omissions; the selection is reported", () => {
    const e = make(60);
    e.selection.set(textPos(e, "Paragraph number 33"), textPos(e, "Paragraph number 33") + 9);
    const ctx = buildContext(e, { feature: "menu", budgetTokens: 400 });
    expect(ctx.truncated).toBe(true);
    expect(ctx.document).toContain("Paragraph number 33");
    expect(ctx.document).not.toContain("Paragraph number 2 ");
    expect(ctx.document).toMatch(/\[… \d+ blocks? omitted …\]/);
    expect(ctx.selection).toBe("Paragraph");
    expect(ctx.selectedBlockIds).toHaveLength(1);
    expect(ctx.document.length).toBeLessThan(400 * 4 + 400);
    // the outline is always complete so the model can navigate
    expect(ctx.outline).toContain("Section 5");
  });

  it("ghost context is a small window: 5 blocks before, 2 after the caret block", () => {
    const e = make(40);
    e.selection.set(textPos(e, "Paragraph number 21") + 5);
    const ctx = buildContext(e, { feature: "ghost" });
    const ids = ctx.document.match(/<!--id:/g)?.length ?? 0;
    expect(ids).toBe(8);
  });

  it("no selection ⇒ empty selection; ids in the markers are the real block ids", () => {
    const e = make(3);
    const ctx = buildContext(e, { feature: "menu" });
    expect(ctx.selection).toBe("");
    const first = e.agent.serializeBlocks()[0];
    expect(ctx.document).toContain(`<!--id:${first?.id}-->`);
  });
});
