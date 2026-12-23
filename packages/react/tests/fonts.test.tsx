import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FontSourcesStyle, fontCss, registerFontFaces, resolveFonts } from "../src/fonts/fonts.tsx";

afterEach(() => vi.unstubAllGlobals());

const brand = {
  brand: {
    label: "Brand",
    name: "Muharrir Brand",
    src: ["/fonts/brand.woff2", "https://cdn.test/brand.woff"],
    fallback: "Georgia, serif",
    descriptors: { sizeAdjust: "98%", weight: "400" },
  },
};

describe("EC-MRK-11 · host fonts: valid CSS, FontFace registration, fallback while loading", () => {
  it("maps each id to its stack, scoped to the editor", () => {
    expect(fontCss(brand)).toBe(
      ':where(.muharrir-root) [data-font="brand"] { font-family: "Muharrir Brand", Georgia, serif; }',
    );
    expect(resolveFonts(brand)[0]?.src).toBe(
      'url("/fonts/brand.woff2") format("woff2"), url("https://cdn.test/brand.woff") format("woff")',
    );
  });

  it("nothing unvalidated reaches the stylesheet: bad ids, names, URLs and stacks are ignored", () => {
    const hostile = {
      "x] { color: red } [y": { src: ["/a.woff2"] },
      okid: { name: 'a"; } body { display:none', src: ["/a.woff2"] },
      javascript: { src: ["javascript:alert(1)"] },
      quote: { src: ['/a.woff2"); } *{'] },
      empty: { src: [] },
      data: { src: ["data:font/woff2;base64,AAAA"] },
      protocol: { src: ["//evil.test/a.woff2"] },
      good: { src: ["/good.woff2"], fallback: "serif; } body {" },
    };
    const resolved = resolveFonts(hostile);
    expect(resolved.map((r) => r.id)).toEqual(["good"]);
    expect(resolved[0]?.stack).toBe('"good", sans-serif'); // a stack with `;`/`}` is replaced by the safe default
    expect(fontCss(hostile)).not.toMatch(/evil|javascript|display:none|color: red/);
  });

  it("registers a FontFace once per document and font (display swap, descriptors passed), failures keep the fallback", async () => {
    const added: unknown[] = [];
    const created: { family: string; source: string; descriptors: Record<string, string> }[] = [];
    class FakeFace {
      constructor(family: string, source: string, descriptors: Record<string, string>) {
        created.push({ family, source, descriptors });
        if (descriptors["weight"] === "boom") throw new Error("invalid descriptor");
      }
      load(): Promise<void> {
        return Promise.reject(new Error("404"));
      }
    }
    const doc = document.implementation.createHTMLDocument("t");
    Object.defineProperty(doc, "fonts", {
      value: { add: (f: unknown) => added.push(f) },
      configurable: true,
    });
    Object.defineProperty(doc.defaultView ?? window, "FontFace", {
      value: FakeFace,
      configurable: true,
    });
    const view = { FontFace: FakeFace };
    Object.defineProperty(doc, "defaultView", { value: view, configurable: true });
    registerFontFaces(doc, brand);
    registerFontFaces(doc, brand); // a second editor or a re-render: no duplicate
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      family: "Muharrir Brand",
      descriptors: { display: "swap", sizeAdjust: "98%", weight: "400" },
    });
    expect(added).toHaveLength(1);
    registerFontFaces(doc, { bad: { src: ["/b.woff2"], descriptors: { weight: "boom" } } });
    expect(added).toHaveLength(1); // the throwing face was skipped, nothing escaped
    await Promise.resolve();
  });

  it("<FontSourcesStyle> renders the style element", () => {
    const { container } = render(<FontSourcesStyle fonts={brand} />);
    expect(container.querySelector("style[data-muharrir-fonts]")?.textContent).toContain(
      'data-font="brand"',
    );
  });
});
