import {
  AttrStep,
  type ProseNode,
  ReplaceAroundStep,
  ReplaceStep,
  type Step,
  type Transaction,
} from "../kernel/index.ts";

const isLocked = (node: ProseNode): boolean => node.attrs["locked"] === true;

/** Does `doc` contain a locked block anywhere? (One scan, only at start-up; afterward {@link stepsAddLock} tracks it.) */
export function hasLocked(doc: ProseNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (isLocked(node)) found = true;
    return !found && !node.isTextblock;
  });
  return found;
}

/** Document ranges a step reads or writes (mark steps have an empty step map, so ask the step). */
function eachRange(step: Step, fn: (from: number, to: number) => void): void {
  if (step instanceof AttrStep) {
    if (step.attr !== "locked" && step.attr !== "id") fn(step.pos, step.pos + 1); // belongs to the node at `pos`
    return;
  }
  let mapped = false;
  step.getMap().forEach((from, to) => {
    mapped = true;
    fn(from, to);
  });
  if (mapped) return;
  const json = step.toJSON() as { from?: unknown; to?: unknown };
  if (typeof json.from === "number" && typeof json.to === "number") fn(json.from, json.to);
}

/** Could this transaction have added a locked block (so the "any locks?" flag must turn on)? */
export function stepsAddLock(tr: Transaction): boolean {
  return tr.steps.some((step) => {
    if (step instanceof AttrStep) return step.attr === "locked" && step.value === true;
    if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) return false;
    let added = false;
    // Only a pasted/moved/duplicated slice can carry locked blocks in; its size is the edit's size.
    step.slice.content.descendants((node) => {
      if (isLocked(node)) added = true;
      return !added;
    });
    return added;
  });
}

/**
 * Position of the first locked block this transaction would edit (its text, marks, attributes, split/join, delete or
 * move), or -1. Unlocking (`locked`) and id repair are always allowed; inserting next to a locked block is too.
 */
export function lockedHit(tr: Transaction): number {
  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i];
    const before = tr.docs[i];
    if (!step || !before) continue;
    let hit = -1;
    eachRange(step, (from, to) => {
      if (hit >= 0) return;
      before.nodesBetween(from, to, (node, pos) => {
        if (hit >= 0) return false;
        if (isLocked(node)) hit = pos;
        return hit < 0;
      });
    });
    if (hit >= 0) return hit;
  }
  return -1;
}
