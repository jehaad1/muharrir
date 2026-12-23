import { describe, expect, it } from "vitest";
import { stepZoom } from "../src/ui/timeline/use-pinch-zoom.ts";

describe("EC-DBX-49 · timeline pinch zoom", () => {
  it("spreading zooms in (finer), pinching zooms out (coarser), clamped at the ends", () => {
    expect(stepZoom("week", "in")).toBe("day");
    expect(stepZoom("week", "out")).toBe("month");
    expect(stepZoom("hour", "in")).toBe("hour");
    expect(stepZoom("year", "out")).toBe("year");
  });
});
