import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Content, Editor } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("EC-REL-11 · EC-REL-12 browser extensions and translation tools", () => {
  it("EC-REL-12 chrome is marked translate=no, the editing surface opts out, static content stays translatable", async () => {
    render(<Editor preset="article" content={doc("hello")} bubble={false} statusBar />);
    const surface = await screen.findByRole("textbox");
    expect(screen.getByRole("toolbar").getAttribute("translate")).toBe("no");
    expect(screen.getAllByRole("status").some((s) => s.getAttribute("translate") === "no")).toBe(
      true,
    );
    // The live editing surface opts out (machine translation rewrites contenteditable text under ProseMirror, which
    // would corrupt the document); nothing above it does, and static content stays translatable.
    expect(surface.getAttribute("translate")).toBe("no");
    expect(surface.parentElement?.closest("[translate=no]")).toBeNull();
    const { container } = render(<Content content={doc("static")} />);
    expect(container.querySelector("[translate=no]")).toBeNull();
  });

  it("EC-REL-11 host attributes reach the editing surface (data-gramm, spellcheck, translate)", async () => {
    render(
      <Editor
        preset="article"
        content={doc("hello")}
        bubble={false}
        attributes={{ "data-gramm": "false", spellcheck: "false", translate: "no" }}
      />,
    );
    const surface = await screen.findByRole("textbox");
    expect(surface.getAttribute("data-gramm")).toBe("false");
    expect(surface.getAttribute("spellcheck")).toBe("false");
    expect(surface.getAttribute("translate")).toBe("no");
  });

  it("EC-REL-11 foreign nodes injected into the surface never reach the document", async () => {
    let editor: import("@muharrir/core").MuharrirEditor | undefined;
    render(
      <Editor
        preset="article"
        content={doc("hello")}
        bubble={false}
        onReady={(e) => (editor = e)}
      />,
    );
    const surface = await screen.findByRole("textbox");
    const before = JSON.stringify(editor?.getJSON().content);
    await act(async () => {
      const ext = document.createElement("grammarly-extension");
      ext.setAttribute("data-grammarly-shadow-root", "true");
      surface.append(ext);
      const p = surface.querySelector("p");
      p?.append(document.createElement("grammarly-ui")); // decoration inside a block
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(editor?.getText()).toBe("hello");
    expect(JSON.stringify(editor?.getJSON().content)).toBe(before);
    expect(editor?.getHTML()).not.toContain("grammarly");
  });
});
