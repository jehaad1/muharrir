/**
 * The due chunk (fetched on the first `@`, or with the editor when chips are labeled or found without `@`): the word
 * reader, the scanner that keeps due chips in step with their words, the chips' labels, keys and menu rows.
 */
import type { DocRange, MarkScanner } from "../../internal/lazy-marks.ts";
import {
  type BlockAt,
  caretIn,
  flatText,
  type MarkSpan,
  markScanner,
  markSpans,
} from "../../internal/mark-scan.ts";
import {
  AddMarkStep,
  type EditorState,
  type MarkType,
  type ProseNode,
} from "../../kernel/index.ts";
import { MADE } from "./labels.ts";
import { type DueContext, readDates, readPhrase } from "./parse.ts";

export { dueKeys, rewriteDue } from "./keys.ts";
export {
  applyUi,
  DISMISS,
  type DueLabel,
  type DueUi,
  dueLabels,
  initUi,
  isoLabel,
  updateDueLabels,
} from "./labels.ts";
export { type DueContext, type DueRead, readDates, readLine, readPhrase } from "./parse.ts";

import { type DueRow, dueRows, pickRows } from "./rows.ts";

export { dueRows } from "./rows.ts";

/**
 * The `@` menu's rows for `query`, in the host's date locale; `null` asks for the date popover's tiles.
 *
 * @example
 * menuRows("tue 5pm", settings); // [{ label: "Tuesday", detail: "Tue, Dec 8, 5:00 PM", … }]
 * @since 1.0.0
 */
export const menuRows = (query: string | null, s: DueSettings): DueRow[] => {
  const lang = (typeof s.dateLocale === "function" ? s.dateLocale() : s.dateLocale) ?? s.lang;
  return query === null ? pickRows(dueContext(s), lang) : dueRows(query, dueContext(s), lang);
};

/** What the scanner needs from the editor besides the document. */
export interface DueSettings {
  readonly type: MarkType;
  readonly now: () => Date;
  readonly lang: string;
  /** Read sure words without `@` ("tomorrow", "next tue", "بكرة") as chips too (a getter follows a setting). */
  readonly auto: boolean | (() => boolean);
  /** The locale of the menu's dates (the `dateLocale` option); `null` = `lang`. */
  readonly dateLocale: string | (() => string) | null;
  readonly weekStart: number | null;
  readonly workweek: readonly number[] | null;
  readonly order: "dmy" | "mdy" | null;
  /** Starts (an `@` or a first word) the person turned back into text: never made into a chip again. */
  readonly dismissed: (state: EditorState) => readonly number[];
}

/** `YYYY-MM-DD`, or with a local wall time `YYYY-MM-DDTHH:mm`. */
const VALUE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/u;
const AT = /(?:^|[\s([{،؛])@(?=\S)/gu;
/** Up to two words after a chip that may make it more exact ("@tue" + " 5pm"). */
const TAIL = /^ [^\s￼]+(?: [^\s￼]+)?/u;

/**
 * How the reader reads in this editor: the host's week, working days and numeric order, or the language's
 * (Arabic: Sunday to Thursday, day before month; otherwise Monday to Friday, and "12/10" is offered both ways).
 *
 * @example
 * dueContext({ now: () => new Date(), lang: "ar", weekStart: null, workweek: null, order: null });
 * @since 1.0.0
 */
export function dueContext(
  s: Pick<DueSettings, "now" | "lang" | "weekStart" | "workweek" | "order">,
): DueContext {
  const ar = s.lang.slice(0, 2) === "ar";
  return {
    now: s.now(),
    weekStart: s.weekStart ?? 0,
    workweek: s.workweek ?? (ar ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5]),
    order: s.order ?? (ar ? "dmy" : orderOf(s.lang)),
  };
}

/** The numeric date order of a regional locale ("en-GB" day first), `null` without a region ("en"). */
function orderOf(lang: string): "dmy" | "mdy" | null {
  if (!lang.includes("-")) return null;
  try {
    const parts = new Intl.DateTimeFormat(lang, { day: "numeric", month: "numeric" })
      .formatToParts(new Date(2026, 11, 31))
      .map((p) => p.type);
    return parts.indexOf("day") < parts.indexOf("month") ? "dmy" : "mdy";
  } catch {
    return null;
  }
}

const inTask = (state: EditorState, block: BlockAt): boolean =>
  state.doc.resolve(block.pos).parent.type.name === "taskItem";

/** No other mark (a link, code, a tag) on these words: only plain words become a chip by themselves. */
function plain(node: ProseNode, from: number, to: number): boolean {
  let ok = true;
  node.nodesBetween(from, to, (child) => {
    if (child.isText && child.marks.length > 0) ok = false;
    return ok;
  });
  return ok;
}

/**
 * A chip keeps its day while its words are the ones it was written with (the day is fixed when written, so
 * "@tomorrow" does not move every day); edited words are read again, and words that no longer read whole lose it.
 */
function keepChip(
  h: MarkSpan,
  text: string,
  ctx: DueContext,
  edited: boolean,
  inside: boolean,
): MarkSpan | null {
  const date = String(h.attrs["date"] ?? "");
  if (!VALUE.test(date)) return null;
  const words = text.slice(h.from, h.to);
  const body = words.startsWith("@") ? words.slice(1) : words;
  const raw = String(h.attrs["raw"] ?? "");
  // Older chips stored the day as `raw`: kept until an edit lands inside their words.
  const legacy = VALUE.test(raw) && raw !== body;
  if (body === raw || !(legacy ? inside : edited)) return h;
  const r = readPhrase(body, ctx);
  return r && r.text === body && r.alt === null
    ? { ...h, attrs: { date: r.value, raw: body } }
    : null;
}

/** A chip followed by words that make it more exact ("@tue" then " 5pm ") takes them in, once they are finished. */
function grow(
  h: MarkSpan,
  text: string,
  ctx: DueContext,
  hold: (from: number, to: number) => boolean,
  touched: (from: number, to: number) => boolean,
): MarkSpan {
  const tail = TAIL.exec(text.slice(h.to));
  if (!tail || !touched(h.to, h.to + tail[0].length)) return h;
  const lead = text[h.from] === "@" ? 1 : 0;
  const r = readPhrase(text.slice(h.from + lead), ctx);
  const to = r ? h.from + lead + r.to : h.to;
  if (!r || to <= h.to || r.alt !== null || hold(h.from, to)) return h;
  return { from: h.from, to, attrs: { date: r.value, raw: r.text } };
}

/** One task line being read: its text, where it starts, and what the edit did to it. */
interface Line {
  readonly node: ProseNode;
  readonly text: string;
  readonly start: number;
  readonly ctx: DueContext;
  readonly dismissed: readonly number[];
  readonly ime: "composing" | "after" | null;
  /** The edit touched `a..b` (offsets in the line), its ends included. */
  readonly touched: (a: number, b: number) => boolean;
  /** Still being typed: the caret is in or right after the words, or a composition (an IME) is open. */
  readonly hold: (a: number, b: number) => boolean;
}

const free = (out: readonly MarkSpan[], a: number, b: number): boolean =>
  !out.some((o) => a < o.to && o.from < b);

/** New chips after an `@` ("@tomorrow ", "@tue 5pm "), once the words are finished. */
function atChips(l: Line, out: MarkSpan[]): void {
  for (const m of l.text.matchAll(AT)) {
    const at = m.index + m[0].length - 1;
    if (l.dismissed.includes(l.start + at) || !free(out, at, at + 1)) continue;
    const r = readPhrase(l.text.slice(at + 1), l.ctx);
    // "12/10" in an unknown order is never committed by itself: the menu offers both days.
    if (!r || r.alt !== null) continue;
    const to = at + 1 + r.to;
    if (free(out, at, to) && !l.hold(at, to))
      out.push({ from: at, to, attrs: { date: r.value, raw: r.text } });
  }
}

/** New chips without `@`: only words that cannot be read another way, and only words this edit finished. */
function autoChips(l: Line, out: MarkSpan[]): void {
  for (const r of readDates(l.text, l.ctx)) {
    if (!r.sure || r.alt !== null || l.text[r.from - 1] === "@") continue;
    if (/^['’]/u.test(l.text.slice(r.to))) continue; // "tomorrow's meeting" is not a date
    // Old text is never turned into a chip behind one's back (typed, a space, Enter, or a composition just ended).
    if (!(l.touched(r.from, r.to) || l.ime === "after") || l.dismissed.includes(l.start + r.from))
      continue;
    if (free(out, r.from, r.to) && !l.hold(r.from, r.to) && plain(l.node, r.from, r.to))
      out.push({ from: r.from, to: r.to, attrs: { date: r.value, raw: r.text } });
  }
}

/** The due spans a task line should carry (see `docs/internals/behaviors.md §4.11`). */
function wantedDues(
  state: EditorState,
  block: BlockAt,
  s: DueSettings,
  changed: readonly DocRange[],
  ime: "composing" | "after" | null,
): MarkSpan[] {
  if (!inTask(state, block)) return [];
  const ctx = dueContext(s);
  const text = flatText(block.node);
  const caret = caretIn(state, block);
  const start = block.pos + 1;
  const line: Line = {
    node: block.node,
    text,
    start,
    ctx,
    dismissed: s.dismissed(state),
    ime,
    touched: (a, b) => changed.some(([x, y]) => x <= start + b && y >= start + a),
    hold: (a, b) => ime === "composing" || (caret !== null && caret >= a && caret <= b),
  };
  const inside = (a: number, b: number): boolean =>
    changed.some(([x, y]) => x < start + b && y > start + a);
  const out: MarkSpan[] = [];
  for (const h of markSpans(block.node, s.type)) {
    const kept = keepChip(h, text, ctx, line.touched(h.from, h.to), inside(h.from, h.to));
    if (kept) out.push(grow(kept, text, ctx, line.hold, line.touched));
  }
  atChips(line, out);
  if (typeof s.auto === "function" ? s.auto() : s.auto) autoChips(line, out);
  return out.sort((a, b) => a.from - b.from);
}

/**
 * The due scanner: due marks on task lines follow their words; a chip it makes is reported (`MADE`) so Backspace
 * right after can turn it back into text.
 *
 * @example
 * dueScanner(settings).sync(trs, oldState, newState);
 * @since 1.0.0
 */
export function dueScanner(s: DueSettings): MarkScanner {
  // An IME composition holds new chips; the edit after it may finish words the composition wrote.
  let ime: "composing" | "after" | null = null;
  const inner = markScanner(
    s.type,
    (state, block, changed) => wantedDues(state, block, s, changed, ime),
    false,
  );
  return {
    sync(transactions, oldState, newState) {
      const composing = transactions.some((tr) => tr.getMeta("composition") !== undefined);
      ime = composing ? "composing" : ime === "composing" ? "after" : null;
      const tr = inner.sync(transactions, oldState, newState);
      if (!composing && transactions.some((t) => t.docChanged)) ime = null;
      if (!tr) return null;
      const caret = newState.selection.from;
      let made: DocRange | null = null;
      for (const step of tr.steps)
        if (step instanceof AddMarkStep && step.mark.type === s.type && step.to <= caret)
          if (!made || step.to > made[1]) made = [step.from, step.to];
      return made ? tr.setMeta(MADE, made) : tr;
    },
    rescan: (state, ranges) => inner.rescan(state, ranges),
  };
}
