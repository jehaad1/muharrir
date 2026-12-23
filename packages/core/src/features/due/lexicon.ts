/**
 * The due reader's words (lazy, in the due chunk): English and Arabic, colloquial and formal, folded the same way the
 * reader folds what is typed.
 */

export const MARK: RegExp = /[ـً-ٰٟ]/u;

/** Arabic folded (hamza on alef, alef maqsura, taa marbuta), marks and tatweel dropped, digits Latin; with a map back. */
export function normalize(text: string): {
  readonly text: string;
  readonly map: readonly number[];
} {
  let out = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (MARK.test(ch)) continue;
    const c = ch.charCodeAt(0);
    let o = ch;
    if (c === 0x623 || c === 0x625 || c === 0x622 || c === 0x671) o = "ا";
    else if (c === 0x649) o = "ي";
    else if (c === 0x629) o = "ه";
    else if (c >= 0x660 && c <= 0x669) o = String.fromCharCode(c - 0x630);
    else if (c >= 0x6f0 && c <= 0x6f9) o = String.fromCharCode(c - 0x6c0);
    out += o;
    map.push(i);
  }
  return { text: out, map };
}

/** The folded form of a word or phrase, lower case and trimmed (for matching only). */
export const fold = (text: string): string =>
  normalize(text).text.toLowerCase().replace(/\s+/gu, " ").trim();

// ---- lexicon ---------------------------------------------------------------------------------------------------

/** Weekday words (folded) to 0 Sunday to 6 Saturday, colloquial and article-less Arabic included. */
export const WEEKDAYS: readonly (readonly [string, number])[] = [
  ["sunday", 0],
  ["monday", 1],
  ["tuesday", 2],
  ["wednesday", 3],
  ["thursday", 4],
  ["friday", 5],
  ["saturday", 6],
  ["tues", 2],
  ["thurs", 4],
  ["thur", 4],
  ["weds", 3],
  ["sun", 0],
  ["mon", 1],
  ["tue", 2],
  ["wed", 3],
  ["thu", 4],
  ["fri", 5],
  ["sat", 6],
  ["الاحد", 0],
  ["الاثنين", 1],
  ["الثلاثاء", 2],
  ["الاربعاء", 3],
  ["الخميس", 4],
  ["الجمعه", 5],
  ["السبت", 6],
  // Colloquial and article-less forms.
  ["الاتنين", 1],
  ["الثلاثا", 2],
  ["التلات", 2],
  ["التلاتاء", 2],
  ["الاربع", 3],
  ["احد", 0],
  ["اثنين", 1],
  ["اتنين", 1],
  ["ثلاثاء", 2],
  ["ثلاثا", 2],
  ["تلات", 2],
  ["اربعاء", 3],
  ["خميس", 4],
  ["جمعه", 5],
  ["سبت", 6],
];
/** Month words (folded) to 0 January to 11 December, English and Arabic. */
export const MONTHS: readonly (readonly [string, number])[] = [
  ["january", 0],
  ["february", 1],
  ["march", 2],
  ["april", 3],
  ["may", 4],
  ["june", 5],
  ["july", 6],
  ["august", 7],
  ["september", 8],
  ["october", 9],
  ["november", 10],
  ["december", 11],
  ["jan", 0],
  ["feb", 1],
  ["mar", 2],
  ["apr", 3],
  ["jun", 5],
  ["jul", 6],
  ["aug", 7],
  ["sep", 8],
  ["sept", 8],
  ["oct", 9],
  ["nov", 10],
  ["dec", 11],
  ["يناير", 0],
  ["فبراير", 1],
  ["مارس", 2],
  ["ابريل", 3],
  ["مايو", 4],
  ["يونيو", 5],
  ["يوليو", 6],
  ["اغسطس", 7],
  ["سبتمبر", 8],
  ["اكتوبر", 9],
  ["نوفمبر", 10],
  ["ديسمبر", 11],
];
/** Small numbers written as words. */
export const NUM_WORDS: readonly (readonly [string, number])[] = [
  ["a", 1],
  ["an", 1],
  ["one", 1],
  ["two", 2],
  ["three", 3],
  ["four", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
  ["eleven", 11],
  ["twelve", 12],
  ["other", 2],
  ["couple", 2],
];

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
/** An alternation, longest first so a short form never shadows a longer one. */
const alt = (words: readonly string[]): string =>
  [...words]
    .sort((a, b) => b.length - a.length)
    .map(esc)
    .join("|");

/** Every weekday word, as a pattern (longest first). */
export const WD: string = alt(WEEKDAYS.map((w) => w[0]));
/** Weekdays that cannot be another word ("on sun", "on sat" can be): the ones "on" turns into a date by itself. */
export const WD_SURE: string = alt(
  WEEKDAYS.map((w) => w[0]).filter((w) => !["sun", "sat", "wed", "weds", "mon"].includes(w)),
);
const MON = alt(MONTHS.map((m) => m[0]));
const NUM = `[0-9]+|${alt(NUM_WORDS.map((n) => n[0]))}`;
/** The Arabic words for tomorrow (folded): غد، غدا، الغد، غدوه، بكره، بكرا، باكر. */
export const AR_TOMORROW: string = alt(["غد", "غدا", "الغد", "غدوه", "بكره", "بكرا", "باكر"]);
const AR_UNIT = alt(["يوم", "ايام", "اسبوع", "اسابيع", "شهر", "اشهر", "سنه", "سنوات"]);
const AR_UNIT_ONE = alt(["يوم", "اسبوع", "شهر", "سنه"]);
const AR_DUAL = alt(["يومين", "اسبوعين", "شهرين"]);
/** "Next" after an Arabic word (الجاي، القادم، المقبل …). */
export const AR_NEXT: string = alt([
  "القادم",
  "القادمه",
  "المقبل",
  "المقبله",
  "الجاي",
  "الجايه",
  "اللي جاي",
]);
const TODAY = "today|tod|tonight|اليوم|الليله";
const YESTERDAY = "yesterday|yday|امس|البارحه";
const TOMORROW = `tomorrow|tmrw?|tmr|tmw|tom|${AR_TOMORROW}`;
const EOM = "end\\s+of\\s+(?:the\\s+)?month|eom|(?:اخر|نهايه)\\s+الشهر";

const DATE_RE =
  `(?:(?:the\\s+)?day\\s+after\\s+tomorrow|overmorrow|${TOMORROW}|${TODAY}|${YESTERDAY}|${EOM}|` +
  "this\\s+weekend|weekend|next\\s+week|next\\s+month|" +
  `(?:next|this)\\s+(?:${WD})|` +
  `(?:after|in)\\s+(?:${NUM})\\s+(?:days?|weeks?|months?|years?)|(?<![!0-9])[0-9]{1,3}\\s*(?:d|w)(?![a-z])|` +
  `[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}[/.][0-9]{1,2}(?:[/.][0-9]{2,4})?|` +
  `[0-9]{1,2}\\s+(?:${MON})(?:\\s+[0-9]{4})?|(?:${MON})\\s+[0-9]{1,2}(?:\\s*,?\\s*[0-9]{4})?|` +
  `نهايه\\s+الاسبوع|الاسبوع\\s+(?:${AR_NEXT})|الشهر\\s+(?:${AR_NEXT})|` +
  `بعد\\s+(?:(?:${NUM})\\s*(?:${AR_UNIT})?|${AR_DUAL}|${AR_TOMORROW}|${AR_UNIT_ONE})|` +
  `(?:${WD})\\s+(?:${AR_NEXT})|(?:${WD}))`;
const ORD_RE = `(?:the\\s+)?[0-9]{1,2}(?:st|nd|rd|th)(?:\\s+of\\s+(?:${MON}))?`;
/** Morning markers after a clock time (am, ص، صباحا, the morning's parts). */
export const AM: string = "a\\.m\\.|am|صباحا|صباح|الصبح|فجرا|ص";
const PM = "p\\.m\\.|pm|مساءا|مساء|المساء|عصرا|العصر|ظهرا|الظهر|المغرب|العشاء|بالليل|ليلا|م";
const TIME_RE = `(?:(at|@|الساعه|ساعه)\\s*)?([0-9]{1,2})(?::([0-9]{2}))?(?:\\s*(${AM}|${PM})(?![a-z\\u0600-\\u06ff]))?`;
const NOON_RE =
  "(?:(?:at|@)\\s+)?(?:noon|midday|midnight)|(?:الساعه\\s+)?(?:الظهر|ظهرا|منتصف\\s+الليل)";
/** A part of the day on its own ("tue morning", "بكرة المغرب"). */
export const PARTS: readonly (readonly [string, number])[] = [
  ["morning", 9 * 60],
  ["afternoon", 15 * 60],
  ["evening", 18 * 60],
  ["night", 21 * 60],
  ["الصبح", 9 * 60],
  ["الصباح", 9 * 60],
  ["الفجر", 5 * 60],
  ["العصر", 15 * 60],
  ["المغرب", 18 * 60],
  ["العشاء", 20 * 60],
  ["بالليل", 21 * 60],
  ["المساء", 18 * 60],
];
const PART_RE = `(?:in\\s+the\\s+)?(?:${alt(PARTS.map((p) => p[0]))})`;
const REL_TIME_RE =
  `in\\s+(?:(${NUM}|an?|half\\s+an?)\\s+)?(hours?|hrs?|minutes?|mins?)|` +
  `بعد\\s+(?:(${NUM})\\s*)?(ساعتين|ساعات|ساعه|دقيقتين|دقائق|دقايق|دقيقه|نص\\s+ساعه|نصف\\s+ساعه|ربع\\s+ساعه)`;

/** The patterns a line is searched with (global; `matchAll` only). */
// module-state-ok: compiled once; read only through `matchAll`, which copies the pattern (no shared `lastIndex`)
export const RX: Readonly<
  Record<"date" | "onDate" | "ord" | "time" | "noon" | "part" | "rel" | "ordTail", RegExp>
> = {
  date: new RegExp(DATE_RE, "giu"),
  onDate: new RegExp(`(?:on|يوم)\\s+(${DATE_RE}|${ORD_RE})`, "giu"),
  ord: new RegExp(ORD_RE, "giu"),
  time: new RegExp(TIME_RE, "giu"),
  noon: new RegExp(NOON_RE, "giu"),
  part: new RegExp(PART_RE, "giu"),
  rel: new RegExp(REL_TIME_RE, "giu"),
  ordTail:
    /^(?:\s+(?:(?:at|@)\s*)?[0-9]{1,2}(?::[0-9]{2})?(?:\s*(?:a\.m\.|p\.m\.|am|pm))?|\s+p[1-4]|\s+[#@]\S+)*\s*$/iu,
};

const re = (source: string): RegExp => new RegExp(`^(?:${source})$`, "iu");
/** The kinds of anchored day phrases. */
type DayPattern =
  | "today"
  | "yesterday"
  | "tomorrow"
  | "afterTomorrow"
  | "eom"
  | "weekend"
  | "nextWeek"
  | "nextMonth"
  | "rel"
  | "short"
  | "relOne"
  | "nextWd"
  | "thisWd"
  | "ord"
  | "dayMonth"
  | "monthDay"
  | "iso"
  | "numeric";
/** Anchored day phrases, one per kind. */
// module-state-ok: compiled once, immutable anchored patterns (`test`/`exec` without `g` keep no state)
export const P: Readonly<Record<DayPattern, RegExp>> = {
  today: re(TODAY),
  yesterday: re(YESTERDAY),
  tomorrow: re(TOMORROW),
  afterTomorrow: re(`(?:the\\s+)?day\\s+after\\s+tomorrow|overmorrow|بعد\\s+(?:${AR_TOMORROW})`),
  eom: re(EOM),
  weekend: re("this\\s+weekend|weekend|نهايه\\s+الاسبوع"),
  nextWeek: re(`next\\s+week|الاسبوع\\s+(?:${AR_NEXT})`),
  nextMonth: re(`next\\s+month|الشهر\\s+(?:${AR_NEXT})`),
  rel: re(`(?:after|in|بعد)\\s+(${NUM}|${AR_DUAL})\\s*(day|week|month|year|${AR_UNIT})?s?`),
  short: re("([0-9]{1,3})\\s*(d|w)"),
  relOne: re(`بعد\\s+(${AR_UNIT_ONE})`),
  nextWd: re(`next\\s+(${WD})|(${WD})\\s+(?:${AR_NEXT})`),
  thisWd: re(`(?:this\\s+)?(${WD})`),
  ord: re(`(?:the\\s+)?([0-9]{1,2})(?:st|nd|rd|th)(?:\\s+of\\s+(${MON}))?`),
  dayMonth: re(`([0-9]{1,2})\\s+(${MON})(?:\\s+([0-9]{4}))?`),
  monthDay: re(`(${MON})\\s+([0-9]{1,2})(?:\\s*,?\\s*([0-9]{4}))?`),
  iso: re("([0-9]{4})-([0-9]{2})-([0-9]{2})"),
  numeric: re("([0-9]{1,2})[/.]([0-9]{1,2})(?:[/.]([0-9]{2,4}))?"),
};
