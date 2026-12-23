import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "../src/index.ts";

const content = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
};

afterEach(cleanup);

describe("the toolbar in a read-only editor", () => {
  it.each(["Text style", "Text color", "Highlight color"])("%s opens nothing", async (name) => {
    const view = (mode: "readOnly" | "edit") => (
      <Editor preset="blocks" toolbar content={content} mode={mode} />
    );
    await act(async () => {
      await import("../src/ui/text-style-menus.tsx");
    });
    const { rerender } = render(view("readOnly"));
    const button = (): HTMLElement => {
      const found =
        name === "Text style"
          ? document.querySelector<HTMLElement>("[data-fit-kind='menu'] button")
          : screen.queryByRole("button", { name });
      if (!found) throw new Error("no button yet");
      return found;
    };
    const disabled = (): string | null => button().getAttribute("aria-disabled");
    await waitFor(() => expect(disabled()).toBe("true"));
    fireEvent.click(button());
    expect(screen.queryByRole("menu")).toBeNull();
    rerender(view("edit"));
    await waitFor(() => expect(disabled()).toBe("false"));
    fireEvent.click(button());
    expect(await screen.findByRole("menu")).toBeTruthy();
  });
});
