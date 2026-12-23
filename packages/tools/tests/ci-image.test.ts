import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");

it("the browser image of every workflow is the Playwright version of the lockfile", () => {
  const lock = readFileSync(join(root, "package-lock.json"), "utf8");
  const version = /"node_modules\/@playwright\/test": \{\s+"version": "([^"]+)"/.exec(lock)?.[1];
  expect(version).toBeDefined();
  const dir = join(root, ".github/workflows");
  const used = readdirSync(dir).flatMap((file) =>
    [...readFileSync(join(dir, file), "utf8").matchAll(/playwright:v([\d.]+)-/g)].map(
      (m) => `${file} ${m[1]}`,
    ),
  );
  expect(used.length).toBeGreaterThan(0);
  expect(used.filter((x) => !x.endsWith(` ${version}`))).toEqual([]);
});
