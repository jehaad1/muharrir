/**
 * The due-date reader (lazy, in the due chunk): English and Arabic words for a day and a time of day, colloquial
 * forms included ("tom", "tue 5pm", "بكرا", "الخميس الجاي", "٥ العصر"), ISO and numeric dates, parts of the
 * day and short units.
 * Everything resolves in the reader's local wall time; values are `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`.
 */
import { addDays, type DueContext, day0, resolveDay } from "./days.ts";
import {
  AR_NEXT,
  AR_TOMORROW,
  fold,
  MARK,
  normalize,
  P,
  PARTS,
  RX,
  WD,
  WD_SURE,
} from "./lexicon.ts";

import { clock, relativeMinutes } from "./times.ts";

export type { DueContext } from "./days.ts";
export { resolveDay } from "./days.ts";
export { fold, normalize } from "./lexicon.ts";

/** A date (and maybe a time) read from the words between `from` and `to`. */
export interface DueRead {
  readonly from: number;
  readonly to: number;
  /** The words as typed. */
  readonly text: string;
  /** `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`. */
  readonly value: string;
  /** The other reading of a numeric date whose order is unknown ("12/10"): never committed without a pick. */
  readonly alt: string | null;
  /** More words could still make it more exact ("tue" can become "tue 5pm"). */
  readonly grow: boolean;
  /** Words that cannot be read another way (auto-detect without `@`). */
  readonly sure: boolean;
}

// ---- reading a line --------------------------------------------------------------------------------------------

type Kind = "due" | "time" | "exact";
interface Cand {
  readonly kind: Kind;
  readonly from: number;
  readonly to: number;
  readonly rank: number;
  readonly days: readonly Date[];
  readonly minutes: number | null;
  /** Words that cannot be read another way. */
  readonly sure: boolean;
  /** A time that is a full clock (meridiem or minutes): no more words can make it more exact. */
  readonly whole: boolean;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const dayValue = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const withTime = (d: Date, minutes: number): string =>
  `${dayValue(d)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
/** The day a time lands on when none is named: today while it is still ahead, else tomorrow. */
const firstDay = (now: Date, minutes: number): Date =>
  minutes > now.getHours() * 60 + now.getMinutes() ? day0(now) : addDays(day0(now), 1);

const SURE_DAY = new RegExp(
  `^(?:(?:the\\s+)?day\\s+after\\s+tomorrow|tomorrow|tonight|today|${AR_TOMORROW}|بعد\\s+(?:${AR_TOMORROW})|` +
    `next\\s+(?:${WD})|(?:on|يوم)\\s+(?:${WD_SURE})|(?:${WD})\\s+(?:${AR_NEXT}))$`,
  "iu",
);
const SURE_MERIDIEM = /^(?:a\.m\.|am|p\.m\.|pm|صباحا|مساء|مساءا|عصرا|ظهرا)$/iu;
const isWord = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}\p{N}\p{M}]/u.test(ch);

/** A clock time ("5pm", "at 9:30", "الساعة ٥"): a bare number without a lead-in, minutes or am/pm is not one. */
function clockCand(m: RegExpExecArray, norm: string): Cand | null {
  const [, lead, hour = "", minute, meridiem] = m;
  if (!lead && !minute && !meridiem) return null;
  const t = clock(hour, minute ? Number(minute) : 0, meridiem);
  if (t === null) return null;
  let from = m.index;
  if (lead && isWord(norm[m.index - 1])) {
    // A lead-in glued to a previous word ("chat at5pm" keeps "at" in the words): only the time is read.
    if (!minute && !meridiem) return null;
    from = m.index + m[0].indexOf(hour, lead.length);
  }
  return {
    kind: "time",
    from,
    to: m.index + m[0].length,
    rank: 4,
    days: [],
    minutes: t,
    sure: meridiem !== undefined && SURE_MERIDIEM.test(meridiem),
    whole: Boolean(meridiem || minute),
  };
}

function candidates(norm: string, ctx: DueContext): Cand[] {
  const out: Cand[] = [];
  // `matchAll` works on a copy of the pattern, so the shared patterns never carry a `lastIndex`.
  const all = (rx: RegExp): RegExpExecArray[] =>
    [...norm.matchAll(rx)].filter((m) => m[0].length > 0);
  const day = (m: RegExpExecArray, phrase: string, rank: number): void => {
    const days = resolveDay(phrase, ctx);
    const words = fold(m[0]);
    // A count too large to be a day still claims its words with no value.
    const counted = days.length === 0 && (P.rel.test(fold(phrase)) || P.short.test(fold(phrase)));
    if (days.length > 0 || counted)
      out.push({
        kind: "due",
        from: m.index,
        to: m.index + m[0].length,
        rank,
        days,
        minutes: null,
        sure: SURE_DAY.test(words),
        whole: false,
      });
  };
  for (const m of all(RX.date)) day(m, m[0], 3);
  for (const m of all(RX.onDate)) day(m, m[1] ?? "", 3);
  for (const m of all(RX.ord))
    if (RX.ordTail.test(norm.slice(m.index + m[0].length))) day(m, m[0], 3);
  for (const m of all(RX.time)) {
    const c = clockCand(m, norm);
    if (c) out.push(c);
  }
  for (const m of all(RX.noon))
    out.push({
      kind: "time",
      from: m.index,
      to: m.index + m[0].length,
      rank: 4,
      days: [],
      minutes: /midnight|منتصف/u.test(m[0]) ? 0 : 12 * 60,
      sure: false,
      whole: true,
    });
  for (const m of all(RX.part)) {
    const word = fold(m[0]).replace(/^in\s+the\s+/u, "");
    const minutes = PARTS.find((p) => p[0] === word)?.[1];
    if (minutes !== undefined)
      out.push({
        kind: "time",
        from: m.index,
        to: m.index + m[0].length,
        rank: 5,
        days: [],
        minutes,
        sure: false,
        whole: true,
      });
  }
  for (const m of all(RX.rel)) {
    const minutes = relativeMinutes(m);
    if (!minutes) continue;
    const step = 5 * 60_000;
    const at = new Date(Math.ceil((ctx.now.getTime() + minutes * 60_000) / step) * step);
    out.push({
      kind: "exact",
      from: m.index,
      to: m.index + m[0].length,
      rank: 3,
      days: [day0(at)],
      minutes: at.getHours() * 60 + at.getMinutes(),
      sure: false,
      whole: true,
    });
  }
  return out;
}

/** Earliest start, then longest, then rank; overlaps lose; on word boundaries only. */
function pick(cands: readonly Cand[], norm: string): Cand[] {
  const bounded = cands.filter((c) => !isWord(norm[c.from - 1]) && !isWord(norm[c.to]));
  const sorted = [...bounded].sort(
    (a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.rank - b.rank,
  );
  const kept: Cand[] = [];
  for (const c of sorted) if (!kept.some((k) => c.from < k.to && c.to > k.from)) kept.push(c);
  return kept;
}

/** A day and a time next to each other (only spaces, or "at"/"on" inside them, between) are one reading. */
function group(kept: readonly Cand[], norm: string): Cand[][] {
  const out: Cand[][] = [];
  for (const c of kept) {
    const last = out[out.length - 1];
    const prev = last?.[last.length - 1];
    const pairs =
      last &&
      prev &&
      last.length === 1 &&
      /^\s+$/u.test(norm.slice(prev.to, c.from)) &&
      ((prev.kind === "due" && c.kind === "time") || (prev.kind === "time" && c.kind === "due"));
    if (pairs && last) last.push(c);
    else out.push([c]);
  }
  return out;
}

function reading(
  g: readonly Cand[],
  text: string,
  map: readonly number[],
  ctx: DueContext,
): DueRead | null {
  const first = g[0];
  const last = g[g.length - 1];
  if (!first || !last) return null;
  const due = g.find((c) => c.kind !== "time");
  const time = g.find((c) => c.kind === "time") ?? (due?.kind === "exact" ? due : undefined);
  const minutes = time?.minutes ?? null;
  const days = due ? due.days : minutes !== null ? [firstDay(ctx.now, minutes)] : [];
  const [d0, d1] = days;
  if (!d0) return null;
  const value = (d: Date): string => (minutes === null ? dayValue(d) : withTime(d, minutes));
  const from = map[first.from] ?? first.from;
  let to = (map[last.to - 1] ?? last.to - 1) + 1;
  while (to < text.length && MARK.test(text[to] ?? "")) to++;
  return {
    from,
    to,
    text: text.slice(from, to),
    value: value(d0),
    alt: d1 ? value(d1) : null,
    grow: time === undefined || !time.whole,
    sure: g.every((c) => c.sure) || (g.some((c) => c.sure && c.kind === "due") && g.length === 2),
  };
}

/**
 * Every date in a line of text, in order: a day and a time next to each other are one reading ("tue 5pm").
 *
 * @example
 * readDates("call Tom tomorrow 5pm", { now, weekStart: 0, workweek: [1, 2, 3, 4, 5], order: null });
 * @since 1.0.0
 */
export function readDates(text: string, ctx: DueContext): DueRead[] {
  const { text: norm, map } = normalize(text);
  const kept = pick(candidates(norm, ctx), norm);
  return group(kept, norm)
    .map((g) => reading(g, text, map, ctx))
    .filter((r): r is DueRead => r !== null);
}

/**
 * The longest date at the very start of `words` (what follows an `@`), or `null`.
 *
 * @example
 * readPhrase("tue 5pm call", ctx); // { text: "tue 5pm", value: "…T17:00", grow: false }
 * @since 1.0.0
 */
export function readPhrase(words: string, ctx: DueContext): DueRead | null {
  const first = readDates(words, ctx)[0];
  return first && first.from === 0 ? first : null;
}

/**
 * One line read as a task: the last day and the last time it names, folded into one value.
 *
 * @example
 * readLine("review tomorrow 5pm", ctx); // { value: "…T17:00", due: "tomorrow", time: "5pm" }
 * @since 1.0.0
 */
export function readLine(
  text: string,
  ctx: DueContext,
): {
  value: string | null;
  due: readonly [string, number] | null;
  time: readonly [string, number] | null;
} {
  const { text: norm, map } = normalize(text);
  const kept = pick(candidates(norm, ctx), norm);
  const span = (c: Cand | undefined): readonly [string, number] | null => {
    if (!c) return null;
    const from = map[c.from] ?? c.from;
    let to = (map[c.to - 1] ?? c.to - 1) + 1;
    while (to < text.length && MARK.test(text[to] ?? "")) to++;
    return [text.slice(from, to), from];
  };
  const due = kept.filter((c) => c.kind !== "time").at(-1);
  const time = kept.filter((c) => c.kind === "time").at(-1);
  const minutes = due?.kind === "exact" ? due.minutes : (time?.minutes ?? null);
  const day = due?.days[0] ?? (minutes !== null ? firstDay(ctx.now, minutes) : undefined);
  return {
    value: day ? (minutes === null ? dayValue(day) : withTime(day, minutes)) : null,
    due: span(due),
    time: due?.kind === "exact" ? null : span(time),
  };
}
