import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor, EditorProvider, useCreateEditor } from "../src/index.ts";

afterEach(cleanup);

/** A click as Safari does it: the press leaves the focus on the page (jsdom moves none either). */
const safariClick = (el: HTMLElement): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  fireEvent.mouseDown(el);
  fireEvent.mouseUp(el);
  fireEvent.click(el);
};

/** The editor's root with a host's own handlers on it. */
function Root(props: React.ComponentProps<"div">): React.JSX.Element {
  const editor = useCreateEditor({ preset: "comment" }, []);
  return (
    <EditorProvider
      editor={editor}
      {...(props.onMouseDown ? { onMouseDown: props.onMouseDown } : {})}
      {...(props.onClickCapture ? { onClickCapture: props.onClickCapture } : {})}
    >
      {props.children}
    </EditorProvider>
  );
}

describe("EC-A11-11 · a clicked button has the focus in Safari too", () => {
  it("gives it to the button before its onClick runs, and keeps the host's handlers", async () => {
    const seen: (Element | null)[] = [];
    const down = vi.fn();
    const click = vi.fn();
    render(
      <Root onMouseDown={down} onClickCapture={click}>
        <button type="button" onClick={() => seen.push(document.activeElement)}>
          <span>Plain</span>
        </button>
      </Root>,
    );
    const button = await screen.findByRole("button", { name: "Plain" });
    safariClick(screen.getByText("Plain"));
    expect(seen).toEqual([button]);
    expect(down).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("leaves alone a button that keeps the caret in the text, and a field that took the focus", async () => {
    render(
      <Editor preset="comment">
        <button type="button" onMouseDown={(e) => e.preventDefault()}>
          Keeps
        </button>
        <button type="button" onMouseDown={() => screen.getByLabelText("Field").focus()}>
          Hands over
        </button>
        <input aria-label="Field" />
      </Editor>,
    );
    const keeps = await screen.findByRole("button", { name: "Keeps" });
    const press = createEvent.mouseDown(keeps);
    fireEvent(keeps, press);
    expect(press.defaultPrevented).toBe(true);
    fireEvent.click(keeps);
    expect(document.activeElement).toBe(document.body);
    safariClick(screen.getByRole("button", { name: "Hands over" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Field"));
  });
});
