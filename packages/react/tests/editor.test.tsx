import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { Content, countText, Editor, formatShortcut, offendingReason } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("<Editor>", () => {
  it("renders an accessible toolbar and an editable, labeled surface", async () => {
    render(<Editor preset="article" content={doc("hello")} bubble={false} />);
    expect(screen.getByRole("toolbar")).toBeTruthy();
    const surface = await screen.findByRole("textbox");
    expect(surface.getAttribute("aria-label")).toBe("Rich text editor");
    expect(surface.getAttribute("contenteditable")).toBe("true");
    expect(surface.textContent).toBe("hello");
  });

  it("toolbar buttons are named, toggle state and keep a single tab stop", async () => {
    render(<Editor preset="article" content={doc("hello")} bubble={false} />);
    const bold = screen.getByRole("button", { name: "Bold" });
    expect(bold.getAttribute("aria-pressed")).toBe("false");
    const stops = screen.getAllByRole("button").filter((b) => b.tabIndex === 0);
    expect(stops).toHaveLength(1);
    // Undo is disabled via aria-disabled (still focusable) when there is no history.
    expect(screen.getByRole("button", { name: /Undo/ }).getAttribute("aria-disabled")).toBe("true");
  });

  it("applies a mark from the toolbar and reflects it in the pressed state", async () => {
    const user = userEvent.setup();
    let editor: import("@muharrir/core").MuharrirEditor | undefined;
    render(
      <Editor
        preset="article"
        content={doc("hello")}
        bubble={false}
        onReady={(e) => (editor = e)}
      />,
    );
    await screen.findByRole("textbox");
    await act(async () => {
      editor?.selection.set(1, 6);
    });
    await user.click(screen.getByRole("button", { name: "Bold" }));
    expect(editor?.getHTML()).toContain("<strong>hello</strong>");
    expect(screen.getByRole("button", { name: "Bold" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("survives React StrictMode double mounting (no destroyed editor, one surface)", async () => {
    let editor: import("@muharrir/core").MuharrirEditor | undefined;
    const { container } = render(
      <StrictMode>
        <Editor preset="mini" content={doc("x")} onReady={(e) => (editor = e)} />
      </StrictMode>,
    );
    await screen.findByRole("textbox");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(editor?.isDestroyed).toBe(false);
    expect(container.querySelectorAll("[contenteditable]")).toHaveLength(1);
  });

  it("destroys the editor on real unmount", async () => {
    let editor: import("@muharrir/core").MuharrirEditor | undefined;
    const { unmount } = render(<Editor preset="mini" onReady={(e) => (editor = e)} />);
    await screen.findByRole("textbox");
    unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(editor?.isDestroyed).toBe(true);
  });

  it("sets direction and theme on the root", async () => {
    const { container } = render(<Editor preset="mini" locale="ar" theme="dark" />);
    await screen.findByRole("textbox");
    const root = container.querySelector(".muharrir-root");
    expect(root?.getAttribute("dir")).toBe("rtl");
    expect(root?.getAttribute("data-muharrir-theme")).toBe("dark");
  });
});

describe("<Content>", () => {
  it("renders sanitized static HTML with no editor", () => {
    const { container } = render(
      <Content
        content={{
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "hi",
                  marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(container.innerHTML).not.toContain("javascript:");
    expect(container.textContent).toBe("hi");
  });
});

describe("helpers", () => {
  it("formats shortcuts per platform", () => {
    expect(formatShortcut("Mod-Shift-z", false)).toBe("Ctrl+Shift+Z");
    expect(formatShortcut("Mod-b", true)).toBe("⌘B");
    // Apple writes its modifiers in one order, however the key was declared.
    expect(formatShortcut("Mod-Shift-z", true)).toBe("⇧⌘Z");
    expect(formatShortcut("Mod-Alt-k", true)).toBe("⌥⌘K");
    expect(formatShortcut("Ctrl-Shift-b", true)).toBe("⌃⇧B");
  });
  it("counts words and graphemes (Arabic, CJK, emoji)", () => {
    expect(countText("").words).toBe(0);
    expect(countText("hello  world").words).toBe(2);
    expect(countText("مرحبا بالعالم").words).toBe(2);
    expect(countText("👨‍👩‍👧").characters).toBe(1);
  });
  it("detects ancestors that break fixed positioning", () => {
    const el = document.createElement("div");
    el.style.transform = "translateZ(0)";
    document.body.append(el);
    expect(offendingReason(getComputedStyle(el))).toBe("transform");
    el.style.transform = "";
    expect(offendingReason(getComputedStyle(el))).toBeNull();
    el.remove();
  });
});

describe("EC-MOB-04 · <Editor mobileToolbar>", () => {
  it("shows a docked toolbar while focused, replaces the fixed and selection toolbars, and keeps the keyboard up", async () => {
    render(<Editor preset="blocks" content={doc("hello world")} mobileToolbar />);
    // Not focused yet: neither the docked toolbar nor the fixed one is rendered.
    expect(screen.queryAllByRole("toolbar")).toHaveLength(0);
    const surface = await screen.findByRole("textbox");
    await act(async () => {
      surface.focus();
    });
    const toolbar = await screen.findByRole("toolbar", { name: "Quick formatting" });
    expect(toolbar.getAttribute("data-context")).toBe("text");
    const bold = within(toolbar).getByRole("button", { name: "Bold" });
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    bold.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(within(toolbar).getByRole("button", { name: "Hide keyboard" })).toBeTruthy();
  });
});
