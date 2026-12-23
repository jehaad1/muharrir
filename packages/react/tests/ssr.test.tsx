import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Content, Editor } from "../src/index.ts";
import { Content as SsrContent } from "../src/ssr.ts";

const doc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Server heading" }] },
    { type: "paragraph", content: [{ type: "text", text: "Readable before any JavaScript." }] },
  ],
};

describe("EC-SSR-01 · <Editor> on the server", () => {
  it("renders the document as static prose (same classes as the live editor) and no contenteditable", () => {
    const html = renderToString(<Editor preset="blocks" content={doc} />);
    expect(html).toContain("Server heading");
    expect(html).toContain("Readable before any JavaScript.");
    expect(html).toContain('class="muharrir-prose"');
    expect(html).toContain("data-muharrir-ssr");
    expect(html).not.toContain("contenteditable");
  });

  it('ssr="none" renders an empty surface', () => {
    const html = renderToString(<Editor preset="blocks" content={doc} ssr="none" />);
    expect(html).not.toContain("Server heading");
  });

  it("`@muharrir/react/ssr` exports the same Content as the main entry", () => {
    expect(SsrContent).toBe(Content);
    expect(renderToString(<SsrContent content={doc} />)).toContain("Server heading");
  });
});

describe("EC-SSR-02 · hydration", () => {
  it("hydrates without a mismatch error, then swaps the static prose for the live editor", async () => {
    const html = renderToString(<Editor preset="blocks" content={doc} />);
    const container = document.createElement("div");
    document.body.append(container);
    // The server markup, adopted through the parser (no innerHTML assignment).
    container.append(...new DOMParser().parseFromString(html, "text/html").body.childNodes);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const caught: unknown[] = [];
    await act(async () => {
      hydrateRoot(container, <Editor preset="blocks" content={doc} />, {
        onRecoverableError: (e) => caught.push(e),
      });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const live = container.querySelector("[contenteditable=true]");
    expect(live?.textContent).toContain("Server heading");
    expect(container.querySelector("[data-muharrir-ssr]")).toBeNull();
    expect(caught).toEqual([]);
    expect(errors.mock.calls.filter((c) => String(c[0]).includes("ydrat"))).toEqual([]);
    errors.mockRestore();
    container.remove();
  });
});

describe("EC-SEC-03 · <Content> of a document nobody checked", () => {
  const evil = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "press",
            marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
          },
        ],
      },
      { type: "image", attrs: { src: "javascript:alert(2)", alt: "a" } },
      { type: "poll", content: [{ type: "text", text: "kept" }] },
    ],
  };

  it.each([
    ["the main entry", Content],
    ["the server entry", SsrContent],
  ])("%s lets no code out and keeps the text", (_name, View) => {
    const html = renderToString(<View content={evil as never} />);
    expect(html).not.toContain("javascript:");
    expect(html).toContain("press");
    expect(html).toContain("kept");
  });
});
