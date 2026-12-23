import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("examples", () => {
  it("the headless Node demo (convert / migrate / agent-op / package / search) runs without a DOM", () => {
    const out = execFileSync("node", ["examples/headless.ts"], {
      cwd: new URL("..", import.meta.url),
      encoding: "utf8",
    });
    expect(out).toContain("migrated: 0 → 1 | true");
    expect(out).toContain("operations: 3 applied, 0 errors");
    expect(out).toContain("exact: true");
    expect(out).toContain("arabic search (محمد): 1 match");
    expect(out).toContain("no DOM was used");
  }, 30_000);
});
