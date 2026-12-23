import { checkSnippets } from "./check-snippets.ts";

const { problems, checked, skipped } = checkSnippets(process.cwd());
for (const p of problems) console.error(`FAIL ${p}`);
console.log(
  `${problems.length === 0 ? "ok  " : "FAIL"} guides: ${checked} code blocks checked, ${skipped} skipped, ${problems.length} problems`,
);
process.exit(problems.length === 0 ? 0 : 1);
