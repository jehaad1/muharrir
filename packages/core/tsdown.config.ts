import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/lean.ts", "src/profiles.ts"],
  format: "esm",
  dts: true,
  platform: "neutral",
  clean: true,
  sourcemap: true,
  treeshake: true,
  unbundle: true, // one file per module, so a consumer drops whole unused features (sideEffects: false)
});
