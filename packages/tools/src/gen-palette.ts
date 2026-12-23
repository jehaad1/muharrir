import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { contrastGate, generatePalette, renderPaletteCss } from "./palette.ts";

/** Regenerate `packages/styles/src/palette.generated.css` (fails if the contrast gate fails). */
const palette = generatePalette();
const failures = contrastGate(palette);
if (failures.length > 0) {
  console.error("Contrast gate failed:", failures);
  process.exit(1);
}
writeFileSync(
  join(process.cwd(), "packages", "styles", "src", "palette.generated.css"),
  renderPaletteCss(palette),
);
console.log("palette.generated.css written; contrast gate passed");
