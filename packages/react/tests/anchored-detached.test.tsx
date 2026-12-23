import { act, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { useAnchored } from "../src/geometry/use-anchored.ts";

/**
 * EC-HND-02: an overlay anchored to a block whose element left the document (the block was rebuilt or removed) must
 * not be drawn: measured, a detached element is a box at the window's corner, and the block handle used to appear there,
 * over the app's logo.
 */
function Probe({ anchor }: { readonly anchor: Element }): React.JSX.Element {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const pos = useAnchored(anchor, el);
  return <div ref={setEl} data-ready={pos.ready ? "yes" : "no"} />;
}

describe("EC-HND-02 overlay anchored to a detached element", () => {
  it("is never ready while its anchor is out of the document", async () => {
    const detached = document.createElement("p");
    const view = render(<Probe anchor={detached} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(view.container.querySelector("div")?.getAttribute("data-ready")).toBe("no");
  });

  it("is placed once its anchor is in the document", async () => {
    const attached = document.createElement("p");
    document.body.append(attached);
    const view = render(<Probe anchor={attached} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(view.container.querySelector("div")?.getAttribute("data-ready")).toBe("yes");
    attached.remove();
  });
});

describe("EC-HND-02 a dismissable overlay whose anchor leaves is closed", () => {
  it("reports detached so the overlay can close itself", async () => {
    const seen: boolean[] = [];
    function Probe2({ anchor }: { readonly anchor: Element }): React.JSX.Element {
      const [el, setEl] = useState<HTMLDivElement | null>(null);
      const pos = useAnchored(anchor, el);
      seen.push(Boolean(pos.detached));
      return <div ref={setEl} />;
    }
    render(<Probe2 anchor={document.createElement("p")} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(seen.at(-1)).toBe(true);
  });
});
