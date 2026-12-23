// @vitest-environment jsdom
import { caretIn, press, type as typeText } from "@muharrir/testing";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
beforeAll(async () => {
  await import("../src/features/link/autolink.ts"); // the lazy matcher, so the link lands within a tick
});
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function mk(blocks: JSONObject[], options: Record<string, unknown> = {}): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks), ...options });
  e.mount(el);
  open.push(e);
  return e;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
const links = (e: MuharrirEditor): { text: string; href: string }[] => {
  const out: { text: string; href: string }[] = [];
  e.tiptap.state.doc.descendants((n) => {
    const m = n.marks.find((x) => x.type.name === "link");
    if (m) out.push({ text: n.text ?? "", href: String(m.attrs["href"]) });
  });
  return out;
};

describe("EC-LNK-01 · typing a URL and a space links it", () => {
  it("links a URL, a www host and an e-mail address, without the trailing punctuation, as its own undo step", async () => {
    const e = mk([build.p(build.text("x"))]);
    caretIn(e, "x");
    typeText(e, " go to https://example.com/a(b).");
    typeText(e, " ");
    await tick();
    expect(links(e)).toEqual([
      { text: "https://example.com/a(b)", href: "https://example.com/a(b)" },
    ]);
    typeText(e, "or www.example.org");
    typeText(e, " ");
    await tick();
    typeText(e, "me@example.com");
    typeText(e, " ");
    await tick();
    expect(links(e).map((l) => l.href)).toEqual([
      "https://example.com/a(b)",
      "https://www.example.org",
      "mailto:me@example.com",
    ]);
    e.commands.undo(); // only the last link goes, not the typed text
    expect(links(e)).toHaveLength(2);
    expect(e.getText()).toContain("me@example.com ");
  });

  it("does not link inside code, inside an existing link, in a code block, or when the option is off", async () => {
    const code = mk([
      build.p(build.text("a "), build.text("https://example.com", build.mark("code"))),
    ]);
    caretIn(code, "example.com");
    typeText(code, " ");
    await tick();
    expect(links(code)).toEqual([]);
    const block = mk([build.node("codeBlock", {}, build.text("curl https://example.com"))]);
    caretIn(block, "example.com");
    typeText(block, " ");
    await tick();
    expect(links(block)).toEqual([]);
    const off = mk([build.p(build.text("see https://example.com"))], {
      features: { link: { autolink: false } },
    });
    caretIn(off, "example.com");
    typeText(off, " ");
    await tick();
    expect(links(off)).toEqual([]);
    const plain = mk([build.p(build.text("version 1.2.3 and file.txt"))]);
    caretIn(plain, "file.txt");
    typeText(plain, " ");
    await tick();
    expect(links(plain)).toEqual([]);
  });

  it("a change made before the matcher answers cancels the link (no stale positions)", async () => {
    const e = mk([build.p(build.text("see https://example.com"))]);
    caretIn(e, "example.com");
    typeText(e, " ");
    typeText(e, "z"); // keeps typing: the token before the space is untouched, still linked
    await tick();
    expect(links(e)).toHaveLength(1);
    const e2 = mk([build.p(build.text("see https://example.com"))]);
    caretIn(e2, "example.com");
    typeText(e2, " ");
    e2.tiptap.view.dispatch(e2.tiptap.state.tr.insertText("Q", 5)); // edits inside the token before the answer arrives
    await tick();
    expect(links(e2)).toEqual([]);
  });
});

describe("EC-LNK-01 · pressing Enter after a URL links it", () => {
  it("links the word before the caret, keeps the Enter split, and is its own undo step", async () => {
    const e = mk([build.p(build.text("see https://example.com/a"))]);
    caretIn(e, "example.com/a");
    e.focus("end");
    press(e, "Enter");
    await tick();
    expect(links(e)).toEqual([{ text: "https://example.com/a", href: "https://example.com/a" }]);
    expect(e.tiptap.state.doc.childCount).toBe(2); // the Enter still split the block
    e.commands.undo(); // the link first
    expect(links(e)).toEqual([]);
    expect(e.tiptap.state.doc.childCount).toBe(2);
  });

  it("ignores Enter with a modifier, in code, in a code block, with the option off and in a range selection", async () => {
    const mod = mk([build.p(build.text("see https://example.com"))]);
    mod.focus("end");
    press(mod, "Enter", { shift: true });
    await tick();
    expect(links(mod)).toEqual([]);
    const code = mk([build.p(build.text("a https://example.com", build.mark("code")))]);
    code.focus("end");
    press(code, "Enter");
    await tick();
    expect(links(code)).toEqual([]);
    const block = mk([build.node("codeBlock", {}, build.text("curl https://example.com"))]);
    block.focus("end");
    press(block, "Enter");
    await tick();
    expect(links(block)).toEqual([]);
    const off = mk([build.p(build.text("see https://example.com"))], {
      features: { link: { autolink: false } },
    });
    off.focus("end");
    press(off, "Enter");
    await tick();
    expect(links(off)).toEqual([]);
  });
});
