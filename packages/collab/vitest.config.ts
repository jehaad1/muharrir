import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@muharrir/core/lean": fileURLToPath(new URL("../core/src/lean.ts", import.meta.url)),
      "@muharrir/core/profiles": fileURLToPath(new URL("../core/src/profiles.ts", import.meta.url)),
      "@muharrir/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@muharrir/testing": fileURLToPath(new URL("../testing/src/index.ts", import.meta.url)),
      "@muharrir/react": fileURLToPath(new URL("../react/src/index.ts", import.meta.url)),
    },
  },
  test: {
    setupFiles: ["./tests/setup-dom.ts"],
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx", "src/**/*.test.ts"],
    environment: "node",
  },
});
