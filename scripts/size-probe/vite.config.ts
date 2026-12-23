import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Probe app config: the real consumer path (built `dist` of each package), optionally from source with `SRC=1`. */
const src = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: process.env["SRC"]
    ? {
        alias: {
          "@muharrir/core/lean": src("../../packages/core/src/lean.ts"),
          "@muharrir/core/profiles": src("../../packages/core/src/profiles.ts"),
          "@muharrir/core": src("../../packages/core/src/index.ts"),
          "@muharrir/react/profiles": src("../../packages/react/src/profiles.ts"),
          "@muharrir/react": src("../../packages/react/src/index.ts"),
        },
      }
    : {},
  logLevel: "silent",
  build: { outDir: "dist", emptyOutDir: true, write: false },
});
