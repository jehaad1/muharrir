import { type Finding, isTestFile, listFiles, read, rel } from "../finding.ts";

const LAYOUT =
  /\b(getBoundingClientRect|getClientRects|offsetTop|offsetLeft|offsetWidth|offsetHeight|scrollHeight|clientHeight|clientWidth|coordsAtPos)\b/;

/** Layout measurement is only allowed in `packages/react/src/geometry/` (PositionService, `docs/internals/geometry.md`). */
export function checkGeometryCalls(root: string): Finding[] {
  const findings: Finding[] = [];
  const files = listFiles(root, /\.(ts|tsx)$/).filter(
    (f) =>
      /packages[\\/](react|core|collab|ai|database|expo)[\\/]src[\\/]/.test(f) &&
      !isTestFile(f) &&
      !/[\\/]geometry[\\/]/.test(f),
  );
  for (const file of files) {
    read(file)
      .split("\n")
      .forEach((line, i) => {
        if (LAYOUT.test(line) && !/geometry-ok:/.test(line) && !/^\s*(\/\/|\*)/.test(line)) {
          findings.push({
            check: "geometry",
            file: rel(root, file),
            line: i + 1,
            message: "Layout measurement outside geometry/: route it through PositionService.",
            severity: "error",
          });
        }
      });
  }
  return findings;
}
