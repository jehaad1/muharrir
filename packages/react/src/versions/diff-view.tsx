import { type BlockDiff, blockText, type JSONObject, type TextOp } from "@muharrir/core";

/** Diff runs with a stable key (their offset in the result), not their list index. */
function runs(ops: readonly TextOp[]): { key: string; op: TextOp }[] {
  let at = 0;
  return ops.map((op) => {
    const key = `${op.op}@${at}`;
    at += op.text.length;
    return { key, op };
  });
}

/** Plain text of a block, truncated for the list. */
const preview = (block: JSONObject): string => {
  const text = blockText(block);
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
};

/** One block-level change as a labeled, screen-reader friendly row. */
export function DiffRow({
  change,
  labels,
}: {
  readonly change: BlockDiff;
  readonly labels: Readonly<Record<BlockDiff["kind"], string>>;
}): React.JSX.Element {
  return (
    <li className="muharrir-diff__row" data-kind={change.kind}>
      <span className="muharrir-diff__kind">{labels[change.kind]}</span>
      {change.kind === "added" ? (
        <ins className="muharrir-diff__text">{preview(change.block)}</ins>
      ) : change.kind === "removed" ? (
        <del className="muharrir-diff__text">{preview(change.block)}</del>
      ) : change.kind === "changed" ? (
        <span className="muharrir-diff__text">
          {change.text
            ? runs(change.text).map(({ key, op }) =>
                op.op === "insert" ? (
                  <ins key={key}>{op.text}</ins>
                ) : op.op === "delete" ? (
                  <del key={key}>{op.text}</del>
                ) : (
                  <span key={key}>{op.text}</span>
                ),
              )
            : preview(change.after)}
        </span>
      ) : null}
    </li>
  );
}
