import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  contrast,
  contrastGate,
  fromHex,
  generatePalette,
  HUES,
  oklch,
  renderPaletteCss,
  toOklch,
} from "../src/palette.ts";

describe("palette (docs/internals/design-system.md §3.3)", () => {
  it("oklch maths is sane: white/black and known contrast ratios", () => {
    expect(oklch(1, 0, 0)).toEqual([255, 255, 255]);
    expect(oklch(0, 0, 0)).toEqual([0, 0, 0]);
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 0);
    expect(contrast(fromHex("#777777"), [255, 255, 255])).toBeGreaterThan(4.4);
  });

  it("every generated pair passes the WCAG AA gate in both themes", () => {
    expect(contrastGate(generatePalette())).toEqual([]);
  });

  it("fixes the legacy palette (yellow/orange text were 2.75:1 and 3.28:1 on white)", () => {
    const p = generatePalette();
    expect(contrast(fromHex(p.light.hues.yellow.fg), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fromHex(p.light.hues.orange.fg), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
  });

  it("the gate actually fails on a bad palette (it is not vacuous)", () => {
    const p = generatePalette();
    const bad = {
      ...p,
      light: {
        ...p.light,
        hues: { ...p.light.hues, yellow: { fg: "#e0c060", bg: p.light.hues.yellow.bg } },
      },
    };
    expect(contrastGate(bad).some((f) => f.pair.startsWith("yellow"))).toBe(true);
  });

  it("palette.generated.css is up to date (run `node packages/tools/src/gen-palette.ts`)", () => {
    const committed = readFileSync(
      new URL("../../styles/src/palette.generated.css", import.meta.url),
      "utf8",
    );
    expect(committed).toBe(renderPaletteCss(generatePalette()));
  });

  it("gate 1: the page ink reads at 7:1 on every tint, in light and dark", () => {
    const p = generatePalette();
    for (const mode of ["light", "dark"] as const) {
      const { neutrals, hues } = p[mode];
      for (const hue of HUES) {
        const ratio = contrast(fromHex(neutrals.fg), fromHex(hues[hue].bg));
        expect(ratio, `${mode} ink on ${hue}-bg`).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it("gate 2: every tint's text color reads at 4.5:1 on the page, in light and dark", () => {
    const p = generatePalette();
    for (const mode of ["light", "dark"] as const) {
      const { neutrals, hues } = p[mode];
      for (const hue of HUES) {
        const ratio = contrast(fromHex(hues[hue].fg), fromHex(neutrals.bg));
        expect(ratio, `${mode} ${hue}-fg on the page`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("the tints are calm: light L .935-.95 C .025-.04, dark L .29-.33 C .03-.05, taupe and gray near neutral", () => {
    const p = generatePalette();
    for (const hue of HUES) {
      const light = toOklch(fromHex(p.light.hues[hue].bg));
      const dark = toOklch(fromHex(p.dark.hues[hue].bg));
      if (hue === "gray") {
        expect(light.c).toBeLessThan(0.012);
        expect(dark.c).toBeLessThan(0.012);
        continue;
      }
      expect(light.l, `light ${hue} L`).toBeGreaterThanOrEqual(0.93);
      expect(light.l, `light ${hue} L`).toBeLessThanOrEqual(0.955);
      expect(dark.l, `dark ${hue} L`).toBeGreaterThanOrEqual(0.285);
      expect(dark.l, `dark ${hue} L`).toBeLessThanOrEqual(0.34);
      if (hue === "brown") {
        expect(light.c).toBeLessThanOrEqual(0.026);
        expect(dark.c, "dark brown is a cool taupe").toBeLessThanOrEqual(0.021);
        continue;
      }
      expect(light.c, `light ${hue} C`).toBeGreaterThanOrEqual(0.024);
      expect(light.c, `light ${hue} C`).toBeLessThanOrEqual(0.042);
      expect(dark.c, `dark ${hue} C`).toBeGreaterThanOrEqual(0.029);
      expect(dark.c, `dark ${hue} C`).toBeLessThanOrEqual(0.051);
    }
    // No olive: the dark yellow leans amber, not green.
    expect(toOklch(fromHex(p.dark.hues.yellow.bg)).h).toBeLessThan(90);
  });

  it("the text colors are low in chroma too (light L about .50 C up to .10, dark L about .80 C up to .08)", () => {
    const p = generatePalette();
    for (const hue of HUES) {
      const light = toOklch(fromHex(p.light.hues[hue].fg));
      const dark = toOklch(fromHex(p.dark.hues[hue].fg));
      expect(light.c, `light ${hue}-fg`).toBeLessThanOrEqual(0.105);
      expect(dark.c, `dark ${hue}-fg`).toBeLessThanOrEqual(0.085);
      expect(light.l, `light ${hue}-fg`).toBeLessThanOrEqual(0.56);
      expect(dark.l, `dark ${hue}-fg`).toBeGreaterThanOrEqual(0.76);
    }
  });
});
