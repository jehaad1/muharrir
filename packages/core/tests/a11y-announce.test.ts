// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

describe("EC-A11-03 · moving a block without a pointer is announced", () => {
  it("raises one polite announcement with the new position, none at the edge", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: build.doc(
        build.p(build.text("one")),
        build.p(build.text("two")),
        build.p(build.text("three")),
      ),
    });
    e.mount(el);
    open.push(e);
    const said: string[] = [];
    e.on("announce", (a) => said.push(a.message));
    e.selection.set(2); // inside "one"
    expect(e.commands.moveBlockDown()).toBe(true);
    expect(said).toEqual(["Moved to position 2 of 3"]);
    e.commands.moveBlockUp();
    expect(said.at(-1)).toBe("Moved to position 1 of 3");
    const before = said.length;
    e.commands.moveBlockUp(); // already first: consumed, nothing moves, nothing is said
    expect(said.length).toBe(before);
  });
});
