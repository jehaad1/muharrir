import type { TextOp } from "@muharrir/core";

const letters = (text: string): number => text.replace(/[^\p{L}\p{N}]/gu, "").length;
const wordCount = (text: string): number => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

/**
 * A word comparison people can read. Two texts that share little are shown whole, the old one and then the new one;
 * otherwise a lone word (or a space) that happens to be in both does not break up the phrase that replaces another.
 */
export function readableDiff(ops: readonly TextOp[]): readonly TextOp[] {
  const side = (skip: TextOp["op"], list: readonly TextOp[] = ops): string =>
    list
      .filter((o) => o.op !== skip)
      .map((o) => o.text)
      .join("");
  const before = side("insert");
  const after = side("delete");
  const kept = letters(
    ops
      .filter((o) => o.op === "equal")
      .map((o) => o.text)
      .join(""),
  );
  const pair = (old: string, fresh: string): TextOp[] => [
    ...(old ? [{ op: "delete", text: old } as const] : []),
    ...(fresh ? [{ op: "insert", text: fresh } as const] : []),
  ];
  if (before && after && kept * 2 < Math.max(letters(before), letters(after)))
    return pair(before, after);

  const out: TextOp[] = [];
  let changed: TextOp[] = [];
  const flush = (): void => {
    out.push(...pair(side("insert", changed), side("delete", changed)));
    changed = [];
  };
  ops.forEach((op, i) => {
    const between = changed.length > 0 && i < ops.length - 1;
    if (op.op !== "equal" || (between && wordCount(op.text) < 2)) changed.push(op);
    else {
      flush();
      out.push(op);
    }
  });
  flush();
  return out;
}
