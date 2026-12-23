import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Editor, EditorErrorBoundary } from "../src/index.ts";

function Bomb({ armed }: { armed: boolean }): React.JSX.Element {
  if (armed) throw new Error("render failure");
  return <p>fine</p>;
}

describe("resilience", () => {
  it("EC-REL-02 an error boundary keeps a render failure from blanking the host and offers retry", async () => {
    const onError = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Host(): React.JSX.Element {
      const [armed, setArmed] = useState(true);
      return (
        <EditorErrorBoundary onError={onError}>
          <Bomb armed={armed} />
          <button type="button" onClick={() => setArmed(false)}>
            disarm
          </button>
        </EditorErrorBoundary>
      );
    }
    render(<Host />);
    expect(screen.getByRole("alert").textContent).toContain("The editor hit a problem");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect(screen.queryByText("fine")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    // Still armed: the boundary re-mounts the children and catches again (no crash of the test tree).
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("a healthy editor shows neither the safe-mode nor the recovery banner", async () => {
    render(<Editor preset="blocks" content={{ type: "doc", content: [{ type: "paragraph" }] }} />);
    await screen.findByRole("textbox");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/recovered unsaved changes/i)).toBeNull();
  });

  it("shows the recovery banner when the journal holds unsaved changes, and Restore applies them", async () => {
    const { memoryKeyValue, createEditor, build } = await import("@muharrir/core");
    const store = memoryKeyValue();
    const content = build.doc(build.p(build.text("saved")));
    const first = createEditor({ preset: "blocks", content, journal: { store, docId: "r1" } });
    first.selection.set(3);
    first.commands.insertText("EDIT");
    await first.recovery.flush();
    first.destroy();
    render(<Editor preset="blocks" content={content} journal={{ store, docId: "r1" }} />);
    const banner = await screen.findByText(/recovered unsaved changes/i);
    expect(banner).toBeTruthy();
    await act(async () => {
      await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    expect((await screen.findByRole("textbox")).textContent).toContain("EDIT");
    expect(screen.queryByText(/recovered unsaved changes/i)).toBeNull();
  });
});
