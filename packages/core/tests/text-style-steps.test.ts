// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { stepFontSize } from "../src/features/text-style/values.ts";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
function mk(text = "hello world"): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "document", content: build.doc(build.p(build.text(text))) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const sizeOf = (e: MuharrirEditor): string | null => e.activeState().textStyle.size;

describe("EC-MRK-12 · font size steps (Mod-Shift-. / Mod-Shift-,)", () => {
  it("stepFontSize walks the scale and pixel sizes inside the range", () => {
    expect(stepFontSize(null, 1, 8, 96)).toBe("lg");
    expect(stepFontSize(null, -1, 8, 96)).toBe("sm");
    expect(stepFontSize("3xl", 1, 8, 96)).toBeNull(); // the end of the scale
    expect(stepFontSize("xs", -1, 8, 96)).toBeNull();
    expect(stepFontSize("sm", 1, 8, 96)).toBe(""); // back to the default size
    expect(stepFontSize("18px", 1, 8, 96)).toBe("20px");
    expect(stepFontSize("18px", -1, 8, 96)).toBe("16px");
    expect(stepFontSize("9px", -1, 8, 96)).toBeNull(); // below the minimum
    expect(stepFontSize("95px", 1, 8, 96)).toBeNull();
  });

  it("the commands step a selection one size at a time and return to no mark at the default", () => {
    const e = mk();
    e.selection.set(1, 6);
    expect(e.commands.increaseFontSize()).toBe(true);
    expect(sizeOf(e)).toBe("lg");
    expect(e.commands.increaseFontSize()).toBe(true);
    expect(sizeOf(e)).toBe("xl");
    expect(e.commands.decreaseFontSize()).toBe(true);
    expect(e.commands.decreaseFontSize()).toBe(true);
    expect(sizeOf(e)).toBeNull(); // default again: the mark is gone
    expect(e.getHTML()).not.toContain("data-size");
    e.commands.setFontSize({ size: "12px" });
    expect(e.commands.decreaseFontSize()).toBe(true);
    expect(sizeOf(e)).toBe("10px");
  });

  it("a caret stores the size for the next typed text, and editors without the feature have no such commands (the chords are checked in the browser)", () => {
    const e = mk();
    e.selection.set(3);
    expect(e.commands.increaseFontSize()).toBe(true); // stored mark
    e.commands.insertText("X");
    expect(e.getHTML()).toMatch(/data-size="lg"[^>]*>X/);
    const plain = createEditor({ preset: "chat", content: build.doc(build.p(build.text("x"))) });
    expect(
      (plain.commands as unknown as Record<string, unknown>)["increaseFontSize"],
    ).toBeUndefined();
    plain.destroy();
  });
});
