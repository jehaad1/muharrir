import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { activeElementOf, Editor, resolvePortalHost, rootOf, ShadowRoot } from "../src/index.ts";

const doc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "inside" }] }],
};

describe("EC-SHD-01 · ShadowRoot", () => {
  it("renders children inside an open shadow root with the given styles (style elements without adoptedStyleSheets)", () => {
    const { container } = render(
      <ShadowRoot styles={[".x { color: red }"]}>
        <p id="in-shadow">hello</p>
      </ShadowRoot>,
    );
    const host = container.querySelector("[data-muharrir-shadow-host]") as HTMLElement; // as-ok: just rendered
    expect(host.shadowRoot).not.toBeNull();
    expect(host.shadowRoot?.querySelector("#in-shadow")?.textContent).toBe("hello");
    // Nothing leaked into the light DOM.
    expect(container.querySelector("#in-shadow")).toBeNull();
    const styled = host.shadowRoot?.querySelector("style")?.textContent ?? "";
    const adopted = host.shadowRoot?.adoptedStyleSheets?.length ?? 0;
    expect(styled.includes("color: red") || adopted === 1).toBe(true);
  });

  it("<Editor shadow> mounts the editor into the shadow tree", async () => {
    const { container } = render(<Editor preset="blocks" content={doc} shadow={{ styles: [] }} />);
    const host = container.querySelector("[data-muharrir-shadow-host]") as HTMLElement; // as-ok: just rendered
    const surface = await waitForValue(() =>
      host.shadowRoot?.querySelector("[contenteditable=true]"),
    );
    expect(surface?.textContent).toBe("inside");
    expect(screen.queryByRole("textbox")).toBeNull(); // not reachable from the light DOM
  });
});

describe("EC-SHD-03 · overlays and focus follow the editor's tree", () => {
  it("resolvePortalHost puts the portal inside the shadow root; rootOf/activeElementOf read that tree", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const root = document.createElement("div");
    const input = document.createElement("input");
    root.append(input);
    shadow.append(root);
    const portal = resolvePortalHost(root);
    expect(portal.element.getRootNode()).toBe(shadow);
    expect(rootOf(root)).toBe(shadow);
    input.focus();
    expect(activeElementOf(root)).toBe(input);
    expect(document.activeElement).toBe(host); // the document only sees the host
    host.remove();
  });

  it("outside the shadow tree the portal host still goes to the body", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const portal = resolvePortalHost(root);
    expect(portal.element.parentNode).toBe(document.body);
    expect(rootOf(root)).toBe(document);
    portal.element.remove();
    root.remove();
  });
});

async function waitForValue<T>(read: () => T | null | undefined, tries = 50): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const value = read();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 20));
  }
  return null;
}
