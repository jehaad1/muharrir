import type { MuharrirEditor } from "@muharrir/core";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Editor } from "../src/index.ts";

const doc = (...blocks: object[]) => ({ type: "doc", content: blocks });
const img = (alt?: string) => ({
  type: "image",
  attrs: { src: "https://example.com/a.png", ...(alt === undefined ? {} : { alt }) },
});

describe("EC-A11-05 · accessibility hints in the status bar", () => {
  it("names the number of issues (and what they are) and stays absent for a clean document", async () => {
    const { unmount } = render(
      <Editor preset="blocks" statusBar content={doc(img(), img("a cat"), img(""))} />,
    );
    const chip = await screen.findByText("1 accessibility issue");
    expect(chip.getAttribute("title")).toBe("Image without alternative text");
    unmount();
    render(<Editor preset="blocks" statusBar content={doc(img("a cat"), img(""))} />);
    await screen.findByText(/words?$/);
    expect(screen.queryByText(/accessibility issue/)).toBeNull();
  });

  it("is localized (Arabic plural)", async () => {
    render(<Editor preset="blocks" statusBar locale="ar" content={doc(img())} />);
    expect(await screen.findByText("مشكلة وصول واحدة")).toBeTruthy();
  });
});

describe("status bar · content the host loads", () => {
  it("counts the new text and drops the old hints, although a silent load is no change to save", async () => {
    let editor: MuharrirEditor | undefined;
    render(<Editor preset="blocks" statusBar content={doc(img())} onReady={(e) => (editor = e)} />);
    await screen.findByText("1 accessibility issue");
    act(() =>
      editor?.setContent(
        doc({ type: "paragraph", content: [{ type: "text", text: "just three words" }] }),
      ),
    );
    expect(await screen.findByText("3 words")).toBeTruthy();
    await screen.findByText("16 characters");
    await expect.poll(() => screen.queryByText(/accessibility issue/)).toBeNull();
    expect(editor?.dirty).toBe(false);
  });
});
