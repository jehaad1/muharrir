import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";

const checks = [];
const add = (name, ok, fix) => checks.push({ name, ok, fix });
const run = (cmd) => {
  try {
    return execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
};

const [major, minor] = process.versions.node.split(".").map(Number);
add(
  `Node ${process.versions.node} (>= 22.18)`,
  major > 22 || (major === 22 && minor >= 18),
  "nvm install 22 && nvm use",
);
const npmV = run("npm --version");
add(`npm ${npmV || "missing"} (>= 10)`, Number(npmV.split(".")[0]) >= 10, "npm i -g npm@10");
add("dependencies installed", existsSync("node_modules/.bin/turbo"), "npm ci");
// Ask git where the hooks are: a worktree has them elsewhere, and `core.hooksPath` may name a folder shared by every
// repository. Lefthook does not install there, so its own advice would not help.
const hooks = run("git rev-parse --git-path hooks") || ".git/hooks";
const shared = run("git config core.hooksPath");
add(
  `git hooks installed (${hooks})`,
  existsSync(`${hooks}/pre-commit`),
  shared
    ? `core.hooksPath is ${shared}, which has no pre-commit hook. Before each commit run: npx biome check --staged`
    : "npx lefthook install",
);
// Let Playwright resolve its own platform-specific cache; an empty cache is not an installed browser.
const pw = chromium.executablePath();
add(`Playwright Chromium (${pw})`, existsSync(pw), "npx playwright install chromium");

let failed = 0;
for (const c of checks) {
  console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name}${c.ok ? "" : `\n     fix: ${c.fix}`}`);
  if (!c.ok) failed++;
}
process.exit(failed ? 1 : 0);
