// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const made: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.destroy();
  document.body.replaceChildren();
});

it("EC-PST-21 a formatted word copied inside the editor keeps its marks when pasted", () => {
  const e = createEditor({
    preset: "blocks",
    content: build.doc(
      build.p(build.text("a "), build.text("bold", { type: "bold" }), build.text(" z")),
    ),
  });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  const slice = e.tiptap.state.doc.slice(3, 7);
  e.selection.set(e.tiptap.state.doc.content.size - 1);
  e.clipboard.paste({
    muharrir: JSON.stringify({
      format: "muharrir-slice",
      version: 1,
      source: e.id,
      cut: false,
      slice: slice.toJSON(),
    }),
    text: "bold",
  });
  const runs = JSON.stringify(e.getJSON());
  expect(runs.match(/"bold"/g)?.length).toBe(4); // two text runs + two marks
});
