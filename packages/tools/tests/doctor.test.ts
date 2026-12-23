import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("doctor rejects an existing but empty browser cache instead of claiming a browser is installed", () => {
  const cache = mkdtempSync(`${tmpdir()}/muharrir-empty-browsers-`);
  try {
    const result = spawnSync(process.execPath, ["scripts/doctor.mjs"], {
      cwd: resolve(import.meta.dirname, "../../.."),
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: cache },
      encoding: "utf8",
    });
    expect(result.stdout).toContain("FAIL Playwright Chromium");
    expect(result.status).toBe(1);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});
