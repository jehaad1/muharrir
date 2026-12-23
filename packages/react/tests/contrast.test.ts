import { describe, expect, it } from "vitest";
import { backgroundHexOf, hexContrast, lowContrast } from "../src/ui/contrast.ts";

describe("EC-MRK-05 · contrast hint for custom colors", () => {
  it("computes WCAG ratios (black on white is 21, equal colors 1)", () => {
    expect(hexContrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(hexContrast("#777777", "#777777")).toBeCloseTo(1, 5);
    expect(hexContrast("not-a-color", "#fff")).toBeNull();
  });

  it("flags colors below 4.5:1 on the background, not above", () => {
    expect(lowContrast("#777777", "#ffffff")).toBe(true); // 4.48:1
    expect(lowContrast("#595959", "#ffffff")).toBe(false); // 7:1
    expect(lowContrast("#202020", "#1b1b1f")).toBe(true); // dark on dark
    expect(lowContrast("#e6e6e6", "#1b1b1f")).toBe(false);
  });

  it("finds the first opaque background above an element, skipping transparent layers", () => {
    const outer = document.createElement("div");
    outer.style.background = "rgb(27, 27, 31)";
    const middle = document.createElement("div");
    middle.style.background = "rgba(0, 0, 0, 0)";
    const inner = document.createElement("span");
    middle.append(inner);
    outer.append(middle);
    document.body.replaceChildren(outer);
    expect(backgroundHexOf(inner)).toBe("#1b1b1f");
    const lone = document.createElement("span");
    document.body.replaceChildren(lone);
    expect(backgroundHexOf(lone)).toBe("#ffffff");
  });
});
