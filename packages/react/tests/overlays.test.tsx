import type { MuharrirEditor } from "@muharrir/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Editor, EditorProvider, Menu, useCreateEditor } from "../src/index.ts";

const doc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
};

function Harness({ onSelect }: { onSelect: (id: string) => void }): React.JSX.Element {
  const editor = useCreateEditor({ preset: "mini" });
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return (
    <EditorProvider editor={editor}>
      <button type="button" ref={setAnchor}>
        anchor
      </button>
      <Menu
        open
        anchor={anchor}
        label="Block type"
        onSelect={onSelect}
        items={[
          { id: "a", label: "Alpha" },
          { id: "b", label: "Beta", disabled: true },
          { id: "c", label: "Gamma", hint: "⌘D" },
        ]}
      />
    </EditorProvider>
  );
}

describe("Menu", () => {
  it("portals out of the editor, navigates by keyboard skipping disabled items, type-ahead and Enter", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = render(<Harness onSelect={onSelect} />);
    const menu = await screen.findByRole("menu", { name: "Block type" });
    expect(container.contains(menu)).toBe(false); // lives in the portal host
    await waitFor(() => expect(document.activeElement).toBe(menu));
    await user.keyboard("{ArrowDown}"); // Alpha → (Beta disabled) → Gamma
    expect(menu.getAttribute("aria-activedescendant")).toBe("muharrir-menu-c");
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("c");
    await user.keyboard("a");
    expect(menu.getAttribute("aria-activedescendant")).toBe("muharrir-menu-a");
  });
});

describe("EC-OVL-11 keys read left to right in a right-to-left menu", () => {
  it("marks a menu item's shortcut as left to right, so ⌘D never reads D⌘", async () => {
    render(<Harness onSelect={vi.fn()} />);
    const menu = await screen.findByRole("menu", { name: "Block type" });
    const hint = menu.querySelector(".muharrir-menu-hint");
    expect(hint?.textContent).toBe("⌘D");
    expect(hint?.getAttribute("dir")).toBe("ltr");
  });
});

describe("link popover", () => {
  it("rejects disallowed URLs with an alert and applies allowed ones", async () => {
    const user = userEvent.setup();
    let editor: MuharrirEditor | undefined;
    render(<Editor preset="article" content={doc} bubble={false} onReady={(e) => (editor = e)} />);
    await screen.findByRole("textbox");
    await act(async () => {
      editor?.selection.set(1, 6);
    });
    await user.click(screen.getByRole("button", { name: /^Link/ }));
    const input = await screen.findByLabelText("Link URL");
    await user.type(input, "javascript:alert(1){Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("This link is not allowed.");
    expect(editor?.getHTML()).not.toContain("<a");
    await user.clear(input);
    await user.type(input, "https://example.com{Enter}");
    await waitFor(() => expect(editor?.getHTML()).toContain('href="https://example.com"'));
    expect(screen.queryByLabelText("Link URL")).toBeNull();
  });
});
