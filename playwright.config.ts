import { defineConfig, devices } from "@playwright/test";

// Keep the native desktop user agent: the preset UA is Windows even on macOS,
// which makes navigator.userAgentData disagree with ProseMirror's navigator.platform.
const { userAgent: _desktopUserAgent, ...desktopChrome } = devices["Desktop Chrome"];

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:5173", trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev -w @muharrir/playground -- --port 5173 --strictPort",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env["CI"],
    timeout: 60_000,
  },
  projects: [
    { name: "chromium", use: { ...desktopChrome } },
    ...(process.env["CI"] || process.env["MUHARRIR_CROSS_BROWSER"] === "1"
      ? [
          { name: "webkit", use: { ...devices["Desktop Safari"] } },
          { name: "firefox", use: { ...devices["Desktop Firefox"] } },
        ]
      : []),
    ...(process.env["CI"]
      ? [
          { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
          { name: "mobile-safari", use: { ...devices["iPhone 14"] } },
        ]
      : []),
    { name: "perf", testDir: "tests/perf", use: { ...desktopChrome } },
  ],
});
