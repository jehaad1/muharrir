import { defineConfig, devices } from "@playwright/test";

/**
 * Consumer fixtures (`docs/internals/platforms.md §3`): the Next.js example apps built and served for real, so SSR, hydration and RSC
 * behavior is tested against the framework (`npm run e2e:next`). Separate from the main config: it builds first.
 */
export default defineConfig({
  testDir: "tests/next",
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["github"]] : "list",
  use: { baseURL: "http://localhost:3001", trace: "retain-on-failure" },
  webServer: [["nextjs-mini", 3001] as const, ["nextjs-pages", 3002] as const].map(
    ([name, port]) => ({
      command: `npm run build -w @muharrir/example-${name} && npm run start -w @muharrir/example-${name}`,
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env["CI"],
      timeout: 240_000,
    }),
  ),
  projects: [
    {
      name: "next-chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
