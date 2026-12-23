/**
 * The due chips' editor-side state (chunk): the host's labels drawn over the words as typed, the chip just made (for
 * Backspace) and the starts the person turned back into text.
 */
import { type DocRange, strongDir } from "../../internal/lazy-marks.ts";
import { changedRanges } from "../../internal/transactions.ts";
import {
  AddMarkStep,
  Decoration,
  DecorationSet,
  type EditorState,
  type MarkType,
  type ProseMark,
  type ProseNode,
  RemoveMarkStep,
  type Transaction,
} from "../../kernel/index.ts";
import { closesTrigger, currentTrigger } from "../behaviors/triggers.ts";
import { describeDue } from "./rows.ts";
import type { DueSettings } from "./scan.ts";

/**
 * How a chip is drawn: its visible words for a value (`raw` is the words as typed); `null` leaves the words as typed.
 */
export type DueLabel = (date: string, raw: string) => string | null;

/** The due plugin's state. */
export interface DueUi {
  readonly labels: DecorationSet;
  /** The chip the scanner just made, until anything else happens (Backspace turns it back into text). */
  readonly made: DocRange | null;
  /** Where chips were turned back into text (an `@` or a first word): the scanner leaves them as text. */
  readonly dismissed: readonly number[];
}

/** Meta of a chip the scanner made (its range). */
export const MADE = "muharrir:due-made";
/** Meta of a chip start the person turned back into text (a position). */
export const DISMISS = "muharrir:due-dismiss";
const MAX_DISMISSED = 64;

/** Words that are only a machine date ("2026-12-06", "2026-12-06 17:30"), as the date popover writes them. */
const MACHINE = /^\d{4}-\d{2}-\d{2}(?: [01]\d:[0-5]\d)?$/;

/**
 * The words of a chip nobody labeled (the host has no `label` option): a chip whose words are a machine date (the
 * popover writes "2026-12-06" when a time is set or cleared) reads "Tomorrow" or "Sun, Dec 6" in `lang`, plus its time;
 * words a person typed ("tomorrow 5pm") stay as they are (`null`). A chip never shows a raw ISO date.
 *
 * @example
 * isoLabel("2026-12-06T17:30", "2026-12-06 17:30", settings); // "Tomorrow, 5:30 PM"
 * @since 1.0.0
 */
export function isoLabel(date: string, raw: string, s: DueSettings): string | null {
  if (!MACHINE.test(raw)) return null;
  const lang = (typeof s.dateLocale === "function" ? s.dateLocale() : s.dateLocale) ?? s.lang;
  const now = s.now();
  const { label, detail } = describeDue(date, lang, now);
  const [y = 0, m = 1, d = 1] = date.slice(0, 10).split("-").map(Number);
  const days = Math.round(
    (new Date(y, m - 1, d).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      864e5,
  );
  if (Math.abs(days) > 1) return detail;
  if (date.length <= 10) return label;
  try {
    const [h = 0, min = 0] = date.slice(11).split(":").map(Number);
    const time = new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" }).format(
      new Date(y, m - 1, d, h, min),
    );
    return `${label}${/^(?:ar|fa|ur)\b/.test(lang) ? "،" : ","} ${time}`;
  } catch {
    return label;
  }
}

/** The chip words of a host with no `label`: machine dates read as words, typed words stay as typed. */
const plain =
  (s: DueSettings): DueLabel =>
  (date, raw) =>
    isoLabel(date, raw, s);

/** The label decorations of the due marks in `from..to`. */
function labelsIn(
  doc: ProseNode,
  from: number,
  to: number,
  type: MarkType,
  label: DueLabel,
  out: Decoration[],
): void {
  let last: { mark: ProseMark; end: number } | null = null;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    const mark = type.isInSet(node.marks);
    if (!mark) {
      last = null;
      return false;
    }
    // A chip that runs over several text nodes shows its label once, on its first one.
    const first = !(last && last.mark === mark && last.end === pos);
    last = { mark, end: pos + node.nodeSize };
    const date = String(mark.attrs["date"] ?? "");
    const words = first ? label(date, String(mark.attrs["raw"] ?? date)) : "";
    // `null`: the words stay as typed (no label drawn); the rest of a chip that runs over several nodes follows its first.
    if (words === null) {
      last = null;
      return false;
    }
    out.push(
      Decoration.inline(
        pos,
        pos + node.nodeSize,
        first
          ? { class: "muharrir-due__words", "data-label": words, dir: strongDir(words) ?? "ltr" }
          : { class: "muharrir-due__words" },
      ),
    );
    return false;
  });
}

/**
 * Every due chip's label, for a whole document (on load, at midnight, when the date style changes).
 *
 * @example
 * dueLabels(doc, schema.marks.due, (date) => date);
 * @since 1.0.0
 */
export function dueLabels(doc: ProseNode, type: MarkType, label: DueLabel): DecorationSet {
  const out: Decoration[] = [];
  labelsIn(doc, 0, doc.content.size, type, label, out);
  return DecorationSet.create(doc, out);
}

/**
 * The labels after a transaction: all drawn again when `refresh`, else mapped and drawn again only in the textblocks
 * the edit touched (O(edit)).
 *
 * @example
 * set = updateDueLabels(set, tr, type, label, false);
 * @since 1.0.0
 */
export function updateDueLabels(
  set: DecorationSet,
  tr: Transaction,
  type: MarkType,
  label: DueLabel,
  refresh: boolean,
): DecorationSet {
  if (refresh) return dueLabels(tr.doc, type, label);
  if (!tr.docChanged) return set;
  let next = set.map(tr.mapping, tr.doc);
  const size = tr.doc.content.size;
  // A mark step moves nothing (its map is empty) but makes or unmakes a chip: its range counts too.
  const marked: DocRange[] = [];
  tr.steps.forEach((step, i) => {
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
      const rest = tr.mapping.slice(i + 1);
      marked.push([rest.map(step.from, -1), rest.map(step.to, 1)]);
    }
  });
  for (const [a, b] of [...changedRanges(tr), ...marked]) {
    const $a = tr.doc.resolve(Math.max(0, Math.min(size, a)));
    const $b = tr.doc.resolve(Math.max(0, Math.min(size, b)));
    const from = $a.start($a.depth > 0 ? 1 : 0);
    const to = $b.end($b.depth > 0 ? 1 : 0);
    const out: Decoration[] = [];
    labelsIn(tr.doc, from, to, type, label, out);
    next = next.remove(next.find(from, to)).add(tr.doc, out);
  }
  return next;
}

/**
 * The first state of the due plugin.
 *
 * @example
 * initUi(state, type, label);
 * @since 1.0.0
 */
export function initUi(
  state: EditorState,
  type: MarkType,
  label: DueLabel | null,
  s: DueSettings,
): DueUi {
  return {
    labels: dueLabels(state.doc, type, label ?? plain(s)),
    made: null,
    dismissed: [],
  };
}

const range = (value: unknown): DocRange | null =>
  Array.isArray(value) && typeof value[0] === "number" && typeof value[1] === "number"
    ? [value[0], value[1]]
    : null;

/**
 * The due plugin's state after a transaction. An `@` menu closed without a pick (Esc, a click away) leaves its words
 * as text for good, like a chip turned back with Backspace.
 *
 * @example
 * applyUi(tr, ui, oldState, type, label, false);
 * @since 1.0.0
 */
export function applyUi(
  tr: Transaction,
  ui: DueUi,
  old: EditorState,
  type: MarkType,
  label: DueLabel | null,
  refresh: boolean,
  s: DueSettings,
): DueUi {
  const labels = updateDueLabels(ui.labels, tr, type, label ?? plain(s), refresh);
  const closed = closesTrigger(tr) ? currentTrigger(old) : null;
  let dismissed = closed?.trigger === "@" ? [...ui.dismissed, closed.from] : ui.dismissed;
  if (tr.docChanged)
    dismissed = dismissed
      .filter((p) => !tr.mapping.mapResult(p).deleted)
      .map((p) => tr.mapping.map(p));
  const own = tr.getMeta(DISMISS);
  if (typeof own === "number") dismissed = [...dismissed, own];
  if (dismissed.length > MAX_DISMISSED) dismissed = dismissed.slice(-MAX_DISMISSED);
  const made = range(tr.getMeta(MADE)) ?? (tr.docChanged || tr.selectionSet ? null : ui.made);
  const same = labels === ui.labels && made === ui.made && dismissed === ui.dismissed;
  return same ? ui : { labels, made, dismissed };
}
