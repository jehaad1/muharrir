import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function testPlan(runs: string): Record<string, unknown> {
  const root = resolve(import.meta.dirname, "../../..");
  const result = spawnSync(
    process.execPath,
    ["node_modules/turbo/bin/turbo", "run", "test", "--filter=@muharrir/core", "--dry=json"],
    { cwd: root, env: { ...process.env, MUHARRIR_FUZZ_RUNS: runs }, encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  const plan: unknown = JSON.parse(result.stdout);
  if (!record(plan) || !Array.isArray(plan["tasks"])) throw new Error("invalid Turbo plan");
  const task: unknown = plan["tasks"].find(
    (value: unknown) => record(value) && value["taskId"] === "@muharrir/core#test",
  );
  if (!record(task)) throw new Error("core test task missing");
  return task;
}

it("a stress fuzz run forwards its requested count in strict mode and has a distinct cache key", () => {
  const a = testPlan("600");
  const b = testPlan("601");
  const environment = a["environmentVariables"];
  if (!record(environment) || !record(environment["specified"]))
    throw new Error("invalid environment metadata");
  expect(environment["specified"]["env"]).toContain("MUHARRIR_FUZZ_RUNS");
  expect(a["hash"]).not.toBe(b["hash"]);
});
