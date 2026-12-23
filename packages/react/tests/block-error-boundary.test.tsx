import { createEditor, type MuharrirError } from "@muharrir/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockErrorBoundary } from "../src/index.ts";

function Boom(): never {
  throw new Error("kaboom");
}

describe("EC-RCT-04 · one failing block does not take the editor down", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows a notice with the raw data, tells onError once, and siblings keep rendering", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined); // React logs caught render errors
    const errors: MuharrirError[] = [];
    const editor = createEditor({ preset: "blocks", onError: (e) => errors.push(e) });
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <>
        <BlockErrorBoundary editor={editor} data={() => ({ viewId: "v1", height: 320 })}>
          <Boom />
        </BlockErrorBoundary>
        <p>sibling</p>
      </>,
    );
    expect(screen.getByRole("alert").textContent).toContain("This block failed to render");
    expect(screen.getByText("sibling")).toBeTruthy();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("E_FEATURE");
    fireEvent.click(screen.getByRole("button", { name: "Copy block data" }));
    expect(writeText).toHaveBeenCalledWith(JSON.stringify({ viewId: "v1", height: 320 }, null, 2));
    editor.destroy();
  });

  it("is translated (ar) and survives data that cannot be serialized", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const editor = createEditor({ preset: "blocks", locale: "ar" });
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <BlockErrorBoundary editor={editor} data={() => circular}>
        <Boom />
      </BlockErrorBoundary>,
    );
    expect(screen.getByRole("alert").textContent).toContain("تعذر عرض هذه الكتلة");
    fireEvent.click(screen.getByRole("button"));
    expect(writeText).not.toHaveBeenCalled();
    editor.destroy();
  });
});
