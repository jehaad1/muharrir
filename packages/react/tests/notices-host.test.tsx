import type { MuharrirEditor } from "@muharrir/core";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Editor } from "../src/index.ts";

const doc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }],
};
const picture = (): File =>
  new File([new Uint8Array([137, 80, 78, 71])], "a.png", { type: "image/png" });

const mount = async (notices?: boolean): Promise<{ editor: MuharrirEditor; heard: string[] }> => {
  let editor: MuharrirEditor | undefined;
  render(
    <Editor
      preset="blocks"
      content={doc}
      bubble={false}
      {...(notices === undefined ? {} : { notices })}
      onReady={(e) => (editor = e)}
    />,
  );
  await screen.findByRole("textbox");
  if (!editor) throw new Error("no editor");
  const heard: string[] = [];
  editor.on("notice", (n) => heard.push(n.message));
  return { editor, heard };
};

describe("EC-OVL-09 the host can take the editor's notices", () => {
  it("by default the editor shows a notice as its own toast, in words a person reads", async () => {
    const { editor, heard } = await mount();
    await act(async () => {
      await editor.uploads.insertFiles([picture()]);
    });
    expect(heard).toEqual(["Pictures and files can’t be added here."]);
    expect(screen.getByText("Pictures and files can’t be added here.").className).toBe(
      "muharrir-toast",
    );
  });

  it("with notices={false} the host still hears every notice, and the editor shows none", async () => {
    const { editor, heard } = await mount(false);
    await act(async () => {
      await editor.uploads.insertFiles([picture()]);
    });
    expect(heard).toEqual(["Pictures and files can’t be added here."]);
    expect(screen.queryByText("Pictures and files can’t be added here.")).toBeNull();
  });
});
