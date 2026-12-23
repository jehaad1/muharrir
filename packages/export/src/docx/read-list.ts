import type { JSONObject } from "@muharrir/core";
import { node } from "../node.ts";
import { FORMATS } from "./parts.ts";

/** A list being read. */
export interface ListNode {
  readonly kind: "bullet" | "ordered";
  /** The numbering instance of its last item, and the definition that counts for it. */
  numId: string;
  readonly counter: string;
  readonly level: number;
  readonly start: number;
  /** Number format (`decimal`, `upperRoman`…). */
  readonly format: string;
  /** Where the text of its items starts, in twips. */
  readonly indent: number;
  readonly parent: ListNode | null;
  readonly items: Part[][];
}
/** What a list item holds, in order. */
export type Part = JSONObject | ListNode;

const TASK = /^([☐☑☒])\s?/;
const TYPE: Readonly<Record<string, string>> = {
  decimal: "1",
  lowerLetter: "a",
  upperLetter: "A",
  lowerRoman: "i",
  upperRoman: "I",
};
/** Two list levels end close to each other in some documents: how far left a paragraph may start and still belong. */
const SLACK = 60;

const isList = (part: Part | undefined): part is ListNode =>
  part !== undefined && "items" in part && "numId" in part;

/** Text of the first run of a block. */
function firstText(block: Part | undefined): string {
  const content = block && !isList(block) ? block["content"] : undefined;
  const head = Array.isArray(content) ? content[0] : undefined;
  return typeof head === "object" &&
    head !== null &&
    "text" in head &&
    typeof head.text === "string"
    ? head.text
    : "";
}

/** Does this block start with the box of a task? */
export const startsWithBox = (block: JSONObject): boolean => TASK.test(firstText(block));

/** A paragraph without its box. */
function unboxed(block: JSONObject): JSONObject {
  const content = Array.isArray(block["content"]) ? [...block["content"]] : [];
  const lead = content[0] as JSONObject | undefined; // as-ok: checked to be a text node by firstText
  const rest = firstText(block).replace(TASK, "");
  if (rest === "") content.shift();
  else content[0] = { ...lead, text: rest };
  const { content: _content, ...bare } = block;
  return content.length > 0 ? { ...bare, content } : bare;
}

/** The deepest open list a paragraph starting at `left` belongs to. */
export function listAt(current: ListNode | null, left: number): ListNode | null {
  let list = current;
  while (list && left < list.indent - SLACK) list = list.parent;
  return list;
}

/** A read list as document JSON; `ordered` is how many ordered lists are around it. */
export function listJson(list: ListNode, ordered = 0): JSONObject {
  const inside = ordered + (list.kind === "ordered" ? 1 : 0);
  const convert = (part: Part): JSONObject => (isList(part) ? listJson(part, inside) : part);
  // A bullet list where every item starts with a ballot box is a task list (that is how the writer draws one).
  if (list.kind === "bullet" && list.items.every(([head]) => TASK.test(firstText(head))))
    return node(
      "taskList",
      {},
      list.items.map(([head, ...rest]) =>
        node("taskItem", { checked: TASK.exec(firstText(head))?.[1] !== "☐" }, [
          ...(head && !isList(head) ? [unboxed(head)] : []),
          ...rest.map(convert),
        ]),
      ),
    );
  const items = list.items.map((parts) => node("listItem", {}, parts.map(convert)));
  if (list.kind === "bullet") return node("bulletList", {}, items);
  const type = list.format === FORMATS[ordered % 3] ? undefined : TYPE[list.format];
  return node(
    "orderedList",
    { ...(list.start !== 1 ? { start: list.start } : {}), ...(type ? { type } : {}) },
    items,
  );
}
