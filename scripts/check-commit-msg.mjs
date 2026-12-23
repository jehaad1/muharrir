import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) process.exit(0);
const first = readFileSync(file, "utf8").split("\n")[0] ?? "";
const ok = /^(feat|fix|docs|refactor|perf|test|build|ci|chore|revert)(\([\w./-]+\))?!?: .{3,}/.test(
  first,
);
if (!ok && !first.startsWith("Merge ")) {
  console.error(
    `Commit message must follow Conventional Commits: "type(scope): subject". Got: ${first}`,
  );
  process.exit(1);
}
