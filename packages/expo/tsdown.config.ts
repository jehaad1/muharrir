import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/dom.tsx"],
  format: "esm",
  dts: true,
  platform: "neutral",
  clean: true,
  sourcemap: true,
  treeshake: true,
});
