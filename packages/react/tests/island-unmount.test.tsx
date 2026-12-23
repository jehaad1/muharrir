import { build, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "../src/index.ts";

afterEach(cleanup);

const content = build.doc(
  build.p(build.text("before")),
  build.node("island", { preset: "comment", doc: build.doc(build.p(build.text("inside"))) }),
  build.p(build.text("after")),
);

/** The page's editor and the card's, once both are there. */
async function mount(onChange: (doc: JSONObject) => void) {
  await import("../src/islands/islands.tsx");
  let editor: MuharrirEditor | null = null;
  const view = render(
    <Editor
      preset="blocks"
      content={content}
      onReady={(e) => {
        editor = e;
      }}
      onChange={(change) => onChange(change.getJSON())}
    />,
  );
  await waitFor(() =>
    expect(view.container.querySelector(".muharrir-island [contenteditable=true]")).not.toBeNull(),
  );
  const parent = editor as unknown as MuharrirEditor; // as-ok: set by onReady before the card mounts
  return { view, parent };
}

/** Type in the card as its own editor does, without waiting for its delayed change event. */
function typeInCard(container: HTMLElement, text: string): void {
  const dom = container.querySelector(".muharrir-island [contenteditable=true]") as HTMLElement & {
    editor?: { commands: { insertContentAt(pos: number, text: string): boolean } };
  };
  if (!dom.editor) throw new Error("no nested editor");
  dom.editor.commands.insertContentAt(1, text);
}

describe("EC-NST-28 · a card with text that is not written yet", () => {
  it("the page's editor is unmounted: the host still gets the text, once, and nothing throws", async () => {
    const onChange = vi.fn<(doc: JSONObject) => void>();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { view } = await mount(onChange);
    act(() => typeInCard(view.container, "typed "));
    view.unmount();
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(JSON.stringify(onChange.mock.calls.at(-1)?.[0])).toContain("typed inside");
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("EC-NST-09 the card is moved: the text goes with it", async () => {
    const { view, parent } = await mount(() => undefined);
    act(() => typeInCard(view.container, "typed "));
    const [card] = parent.blocks.list().filter((b) => b.type === "island");
    const last = parent.blocks.list().at(-1);
    if (!card || !last) throw new Error("no blocks");
    await act(async () => {
      parent.blocks.move([card.id], { after: last.id });
      await Promise.resolve();
    });
    await waitFor(() => expect(JSON.stringify(parent.getJSON())).toContain("typed inside"));
  });
});
