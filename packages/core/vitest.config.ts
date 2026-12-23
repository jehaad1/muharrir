import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@muharrir/core/lean": fileURLToPath(new URL("./src/lean.ts", import.meta.url)),
      "@muharrir/core/profiles": fileURLToPath(new URL("./src/profiles.ts", import.meta.url)),
      "@muharrir/core": fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      "@muharrir/testing": fileURLToPath(new URL("../testing/src/index.ts", import.meta.url)),
    },
  },
  test: {
    setupFiles: ["./tests/setup-dom.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.d.ts", "src/index.ts", "src/kernel/augment.ts"],
      reporter: ["text-summary", "json-summary"],
    },
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx", "src/**/*.test.ts"],
    // Timing budgets are measured in an otherwise idle process (`npm run perf:headless`), never beside other suites.
    exclude: process.env["MUHARRIR_PERF"] ? [] : ["**/node_modules/**", "tests/perf.test.ts"],
    environment: "node",
    // Shared CI/turbo runners run every package at once; generous headroom, never a skipped test.
    testTimeout: 20_000,
    // Turbo runs every package at once on few cores; two workers keep the runner responsive enough that the
    // worker→runner RPC (`onTaskUpdate`, 60 s) never starves while a heavy corpus test is running.
    maxWorkers: 2,
    minWorkers: 1,
  },
});
