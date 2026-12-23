import type { MuharrirEditor } from "@muharrir/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Editor, useEditorContext } from "../src/index.ts";

const p = (id: string, text: string) => ({
  type: "paragraph",
  attrs: { id },
  content: [{ type: "text", text }],
});
const doc = { type: "doc", content: [p("aaaaaaaaaaaa", "one"), p("bbbbbbbbbbbb", "two")] };

function Opener({ id }: { id: string }): React.JSX.Element {
  const { openBlockMenu } = useEditorContext();
  return (
    <button type="button" onClick={() => openBlockMenu(id)}>
      open menu
    </button>
  );
}

async function setup() {
  const user = userEvent.setup();
  let editor: MuharrirEditor | undefined;
  render(
    <Editor preset="blocks" blocks content={doc} onReady={(e) => (editor = e)}>
      <Opener id="aaaaaaaaaaaa" />
    </Editor>,
  );
  const surface = await screen.findByRole("textbox");
  await waitFor(() => expect(editor).toBeDefined());
  await import("../src/blocks/block-menu.tsx");
  if (!editor) throw new Error("no editor");
  return { user, editor, surface };
}

describe("EC-SYN-06 · remote delete of the block an overlay is about", () => {
  it("the block menu closes when its block is removed by someone else, and focus returns to the text", async () => {
    const { user, editor, surface } = await setup();
    await user.click(screen.getByRole("button", { name: "open menu" }));
    await screen.findByRole("menu");
    await act(async () => {
      editor.blocks.remove("aaaaaaaaaaaa" as never);
    });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(surface));
    expect(editor.getText()).toBe("two");
  });

  it("the menu stays open when a different block is removed", async () => {
    const { user, editor } = await setup();
    await user.click(screen.getByRole("button", { name: "open menu" }));
    await screen.findByRole("menu");
    await act(async () => {
      editor.blocks.remove("bbbbbbbbbbbb" as never);
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("menu")).not.toBeNull();
  });
});
