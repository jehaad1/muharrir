import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const info = {
  name: "@muharrir/core",
  filename: "muharrir-core-0.0.0.tgz",
  files: [{ path: "package.json" }],
  size: 10,
  unpackedSize: 20,
};

function parse(output: unknown) {
  return spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import { readPackInfo } from "./scripts/npm-pack-output.mjs"; process.stdout.write(JSON.stringify(readPackInfo(process.argv[1], "@muharrir/core")));',
      JSON.stringify(output),
    ],
    { cwd: resolve(import.meta.dirname, "../../.."), encoding: "utf8" },
  );
}

it("release checks accept the npm 10/11 array and npm 12 workspace-map pack output", () => {
  for (const output of [[info], { "@muharrir/core": info }]) {
    const result = parse(output);
    expect(result.status, result.stderr).toBe(0);
    const parsed: unknown = JSON.parse(result.stdout);
    expect(parsed).toEqual(info);
  }
});

it("pack output must identify the requested package and contain valid metadata", () => {
  for (const output of [
    [],
    [null],
    [{ ...info, name: "@muharrir/other" }],
    [{ ...info, files: null }],
  ]) {
    const result = parse(output);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Invalid npm pack metadata for @muharrir/core");
  }
});
