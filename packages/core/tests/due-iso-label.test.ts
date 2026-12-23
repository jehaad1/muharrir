import { describe, expect, it } from "vitest";
import { isoLabel } from "../src/features/due/labels.ts";
import type { DueSettings } from "../src/features/due/scan.ts";

const now = new Date(2026, 11, 5, 9, 0);
const at = (lang: string): DueSettings =>
  ({ lang, now: () => now, dateLocale: null }) as unknown as DueSettings;

describe("EC-DUE-21 a chip without a host label never shows a raw date", () => {
  it("reads a machine date in words (en)", () => {
    expect(isoLabel("2026-12-06", "2026-12-06", at("en"))).toBe("Tomorrow");
    expect(isoLabel("2026-12-06T17:30", "2026-12-06 17:30", at("en"))).toBe("Tomorrow, 5:30 PM");
    expect(isoLabel("2026-12-12", "2026-12-12", at("en"))).toBe("Sat, Dec 12");
  });
  it("reads it in the UI language (ar), with the Arabic comma", () => {
    expect(isoLabel("2026-12-06", "2026-12-06", at("ar"))).toBe("غدا");
    expect(isoLabel("2026-12-06T09:15", "2026-12-06 09:15", at("ar"))).toMatch(
      /^غدا، .*[9٩]:[1١][5٥]/u,
    );
  });
  it("leaves words a person typed as they are", () => {
    expect(isoLabel("2026-12-06", "tomorrow", at("en"))).toBeNull();
    expect(isoLabel("2026-12-06T17:30", "بكرة ٥ م", at("ar"))).toBeNull();
  });
});
