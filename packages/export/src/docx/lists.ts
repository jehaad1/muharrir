import { type DocNode, num } from "../node.ts";
import { type Ctx, lose } from "./context.ts";
import { FORMATS, type ListNumbering } from "./parts.ts";

const FORMAT_OF: Readonly<Record<string, string>> = {
  "1": "decimal",
  a: "lowerLetter",
  A: "upperLetter",
  i: "lowerRoman",
  I: "upperRoman",
};
/** The deepest list level Word has. */
const DEEPEST = 8;

const KINDS: Readonly<Record<string, ListNumbering["kind"]>> = {
  bulletList: "bullet",
  orderedList: "ordered",
  taskList: "task",
};

/** Is this block a list? */
export const isList = (node: DocNode | undefined): boolean =>
  node !== undefined && node.type in KINDS;

/** Where a list sits. */
export interface ListPlace {
  readonly level: number;
  /** How many ordered lists are around it (that decides 1. / a. / i.). */
  readonly ordered: number;
  /** The list right before it, if any: two in a row must not read as one. */
  readonly previous: DocNode | undefined;
}

/** The level and numbering instance of a list's items. */
export function numberingOf(
  list: DocNode,
  place: ListPlace,
  ctx: Ctx,
): { readonly level: number; readonly numId: number } {
  const kind = KINDS[list.type] ?? "bullet";
  const level = Math.min(DEEPEST, place.level);
  if (place.level > DEEPEST) lose(ctx, "node", list.type, "nesting");
  const shared = kind === "bullet" ? 1 : 2;
  if (kind !== "ordered" && place.previous?.type !== list.type) return { level, numId: shared };
  const type = list.attrs["type"];
  ctx.lists.push({
    kind,
    level,
    start: Math.max(0, Math.trunc(num(list.attrs["start"], 1))),
    format:
      (typeof type === "string" ? FORMAT_OF[type] : undefined) ??
      FORMATS[place.ordered % 3] ??
      "decimal",
  });
  return { level, numId: ctx.lists.length + 2 };
}
