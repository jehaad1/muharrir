import { defineConfig, devices } from "@playwright/test";

/** The exported site, served the way a static host does. Run `npm run build` first. */
const { userAgent: _, ...desktop } = devices["Desktop Chrome"];
export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  reporter: "list",
  use: { baseURL: "http://localhost:5402", trace: "retain-on-failure" },
  webServer: {
    command: "node scripts/serve.ts",
    env: { PORT: "5402" },
    url: "http://localhost:5402",
    reuseExistingServer: false,
  },
  projects: [{ name: "chromium", use: desktop }],
});
