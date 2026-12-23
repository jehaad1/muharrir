import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Editor } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe("EC-LOD-10 · the content prop is read once", () => {
  it("warns once (development) when content changes identity but documentKey does not; the editor keeps its document", async () => {
    const log = logger();
    const { rerender } = render(
      <Editor preset="comment" content={doc("first")} documentKey="a" logger={log} />,
    );
    await screen.findByRole("textbox");
    rerender(<Editor preset="comment" content={doc("second")} documentKey="a" logger={log} />);
    rerender(<Editor preset="comment" content={doc("third")} documentKey="a" logger={log} />);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("documentKey");
    expect((await screen.findByRole("textbox")).textContent).toContain("first");
  });

  it("is quiet when the content is stable, or when documentKey changes with it", async () => {
    const log = logger();
    const stable = doc("same");
    const { rerender } = render(
      <Editor preset="comment" content={stable} documentKey="a" logger={log} />,
    );
    await screen.findByRole("textbox");
    rerender(<Editor preset="comment" content={stable} documentKey="a" logger={log} />);
    rerender(<Editor preset="comment" content={doc("other")} documentKey="b" logger={log} />);
    expect(log.warn).not.toHaveBeenCalled();
    expect((await screen.findByRole("textbox")).textContent).toContain("other");
  });
});
