import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/server.ts"],
  format: "esm",
  dts: true,
  platform: "neutral",
  clean: true,
  sourcemap: true,
  treeshake: true,
});
