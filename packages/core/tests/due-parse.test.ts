import { describe, expect, it } from "vitest";
import {
  type DueContext,
  fold,
  readDates,
  readLine,
  readPhrase,
} from "../src/features/due/parse.ts";
import phrases from "./fixtures/date-phrases.json" with { type: "json" };

/** The three clocks of the fixture (local wall time): Wed, Sat night, New Year's night. */
const NOWS: Readonly<Record<string, Date>> = {
  A: new Date(2026, 9, 28, 9, 15, 30),
  B: new Date(2026, 0, 31, 22, 0),
  C: new Date(2026, 0, 1, 0, 15),
};
const ctx = (now: Date, over: Partial<DueContext> = {}): DueContext => ({
  now,
  weekStart: 0,
  workweek: [1, 2, 3, 4, 5],
  order: null,
  ...over,
});
/** Wed 2026-10-28 09:15:30, a Gulf week (Sunday to Thursday). */
const A = ctx(NOWS["A"] as Date, { workweek: [0, 1, 2, 3, 4] });

/**
 * Where the editor's rule differs from the fixture on purpose: "next <day>" is that day in NEXT week (the fixture adds
 * a week to the coming one). From Wed 2026-10-28 with weeks from Sunday, next week is Nov 1 to Nov 7.
 */
const NEXT_WEEK_RULE: Readonly<Record<string, string>> = {
  "gym next mon": "2026-11-02",
  "اجتماع الخميس القادم": "2026-11-05",
  // Numeric dates are not in the fixture's grammar (read in the reader's order, day first when only that order is a date).
  "party 21/10": "2027-10-21",
};

describe("EC-DUE-12 · dates and times of a task line, as a list of cases", () => {
  const cases = phrases as readonly {
    t: string;
    now: string;
    gulf: boolean;
    workweek: number[] | null;
    weekStart: number | null;
    value: string | null;
    tokens: [string, string, number][];
  }[];
  it("EC-DUE-12 keeps every case of the fixture", () => {
    expect(cases.length).toBeGreaterThan(190);
  });
  for (const c of cases)
    it(`EC-DUE-12 ${JSON.stringify(c.t)}`, () => {
      const work = c.workweek ?? (c.gulf ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5]);
      const got = readLine(
        c.t,
        ctx(NOWS[c.now] as Date, { workweek: work, weekStart: c.weekStart ?? 0 }),
      );
      expect(got.value).toBe(NEXT_WEEK_RULE[c.t] ?? c.value);
      const due = c.tokens.filter((t) => t[0] === "due").at(-1);
      const time = c.tokens.filter((t) => t[0] === "time").at(-1);
      if (due) expect(got.due).toEqual([due[1], due[2]]);
      if (time) expect(got.time).toEqual([time[1], time[2]]);
    });
});

describe("EC-DUE-13 · words in English and Arabic, colloquial and formal", () => {
  const day = (words: string, c = A): string | null => readPhrase(words, c)?.value ?? null;
  it("EC-DUE-13 relative days", () => {
    for (const w of ["today", "tod", "tonight", "اليوم", "الليلة"])
      expect(day(w)).toBe("2026-10-28");
    for (const w of [
      "tomorrow",
      "tom",
      "tmr",
      "tmrw",
      "tmw",
      "بكرة",
      "بكره",
      "بكرا",
      "باكر",
      "غدا",
      "غداً",
      "الغد",
      "غدوه",
    ])
      expect(day(w), w).toBe("2026-10-29");
    for (const w of ["yesterday", "أمس", "امس"]) expect(day(w), w).toBe("2026-10-27");
    for (const w of ["day after tomorrow", "بعد بكرة", "بعد بكره"])
      expect(day(w), w).toBe("2026-10-30");
  });
  it("EC-DUE-13 weekdays: alone the coming one (today counts), next means next week", () => {
    expect(day("wed")).toBe("2026-10-28");
    for (const w of ["tue", "tues", "tuesday", "الثلاثاء", "ثلاثاء", "الثلاثا"])
      expect(day(w), w).toBe("2026-11-03");
    for (const w of ["thu", "thur", "thurs", "الخميس", "خميس"])
      expect(day(w), w).toBe("2026-10-29");
    for (const w of ["next tue", "الثلاثاء الجاي", "الثلاثاء القادم"])
      expect(day(w), w).toBe("2026-11-03");
    expect(day("next fri")).toBe("2026-11-06");
    expect(day("this fri")).toBe("2026-10-30");
    expect(day("الجمعة")).toBe("2026-10-30");
  });
  it("EC-DUE-13 spans and calendar dates", () => {
    for (const w of ["in 3 days", "3d", "بعد ٣ أيام", "بعد 3 ايام"])
      expect(day(w), w).toBe("2026-10-31");
    expect(day("بعد يومين")).toBe("2026-10-30");
    for (const w of ["2w", "in 2 weeks", "بعد اسبوعين"]) expect(day(w), w).toBe("2026-11-11");
    expect(day("بعد أسبوع")).toBe("2026-11-04");
    for (const w of ["next week", "الأسبوع الجاي", "الاسبوع القادم"])
      expect(day(w), w).toBe("2026-11-01");
    for (const w of ["end of month", "آخر الشهر", "نهاية الشهر"])
      expect(day(w), w).toBe("2026-10-31");
    for (const w of ["dec 10", "10 dec", "Dec 10", "١٠ ديسمبر", "ديسمبر 10"])
      expect(day(w), w).toBe("2026-12-10");
    expect(day("Dec 10 2027")).toBe("2027-12-10");
    expect(day("2027-03-14")).toBe("2027-03-14");
    expect(day("oct 1")).toBe("2027-10-01"); // passed this year: next year's
  });
  it("EC-DUE-13 times, alone and with a day", () => {
    const at = (w: string): string | null => day(w);
    for (const w of ["12pm", "12PM", "12 pm", "noon", "الظهر"])
      expect(at(w), w).toBe("2026-10-28T12:00");
    expect(at("9am")).toBe("2026-10-29T09:00"); // already past today: tomorrow
    expect(at("9:30")).toBe("2026-10-28T09:30");
    expect(at("21:00")).toBe("2026-10-28T21:00");
    expect(at("midnight")).toBe("2026-10-29T00:00");
    expect(at("tue 5pm")).toBe("2026-11-03T17:00");
    expect(at("tom 9am")).toBe("2026-10-29T09:00");
    expect(at("fri at noon")).toBe("2026-10-30T12:00");
    expect(at("tomorrow morning")).toBe("2026-10-29T09:00");
    expect(at("tue evening")).toBe("2026-11-03T18:00");
    expect(at("بكرة الساعة ٥")).toBe("2026-10-29T17:00");
    expect(at("بكرا ٥ العصر")).toBe("2026-10-29T17:00");
    expect(at("الخميس ٨ ص")).toBe("2026-10-29T08:00");
    expect(at("الخميس ٨ م")).toBe("2026-10-29T20:00");
    expect(at("بكرة المغرب")).toBe("2026-10-29T18:00");
    expect(at("بكرة الفجر")).toBe("2026-10-29T05:00");
    expect(at("بكرة بالليل")).toBe("2026-10-29T21:00");
    expect(at("بكره ٩:٣٠")).toBe("2026-10-29T09:30");
  });
  it("EC-DUE-13 hamza, taa marbuta, alef maqsura, tatweel, case and diacritics are folded", () => {
    expect(fold("الأربعاء")).toBe(fold("الاربعاء"));
    expect(fold("الجمعة")).toBe(fold("الجمعه"));
    expect(fold("بكـــرة")).toBe("بكره");
    expect(day("الأربعاء")).toBe("2026-10-28");
    expect(day("غَدًا")).toBe("2026-10-29");
    expect(day("TOMORROW")).toBe("2026-10-29");
    expect(day("بكـرة")).toBe("2026-10-29");
  });
  it("EC-DUE-13 12/10 follows the reader's order; unknown order offers both, never one guess", () => {
    expect(readPhrase("12/10", ctx(NOWS["A"] as Date, { order: "dmy" }))?.value).toBe("2027-10-12"); // Oct 12 has passed: next year's
    expect(readPhrase("12/10", ctx(NOWS["A"] as Date, { order: "mdy" }))?.value).toBe("2026-12-10");
    const unknown = readPhrase("12/10", A);
    expect([unknown?.value, unknown?.alt].sort()).toEqual(["2026-12-10", "2027-10-12"]);
    expect(readPhrase("25/12", A)?.alt).toBeNull(); // only one order is a date
  });
});

describe("EC-DUE-13 · the calendar quick-add cases (PersonalBot), from Sat 2026-11-07 15:00", () => {
  const sat = ctx(new Date(2026, 10, 7, 15, 0));
  const line = (text: string): string | null => readLine(text, sat).value;
  it("EC-DUE-13 days and times in English", () => {
    expect(line("lunch with Sara Thursday 1pm")).toBe("2026-11-12T13:00");
    expect(line("Dentist tomorrow at 4:30 pm")).toBe("2026-11-08T16:30");
    expect(line("standup today 09:15")).toBe("2026-11-07T09:15");
    expect(line("a Saturday")).toBe("2026-11-07");
    expect(line("gym next Monday")).toBe("2026-11-09");
    expect(readLine("trip next Friday", ctx(new Date(2026, 10, 11))).value).toBe("2026-11-20");
    expect(readLine("trip Friday", ctx(new Date(2026, 10, 11))).value).toBe("2026-11-13");
    expect(line("trip in 3 days")).toBe("2026-11-10");
    expect(line("review in 2 weeks")).toBe("2026-11-21");
    expect(line("day after tomorrow dinner")).toBe("2026-11-09");
    expect(line("exam 12 Nov")).toBe("2026-11-12");
    expect(line("exam Nov 3")).toBe("2027-11-03");
    expect(line("flight 2027-01-05 8am")).toBe("2027-01-05T08:00");
    expect(line("year end Dec 31 2026")).toBe("2026-12-31");
    expect(line("Buy 3 apples")).toBeNull();
  });
  it("EC-DUE-13 days and times in Arabic", () => {
    expect(line("اجتماع الفريق غدا الساعة 3 عصرا")).toBe("2026-11-08T15:00");
    expect(line("غداء مع سارة الخميس 1 ظهرا")).toBe("2026-11-12T13:00");
    expect(line("موعد الطبيب اليوم ٤:٣٠ م")).toBe("2026-11-07T16:30");
    expect(line("سفر ١٢ نوفمبر")).toBe("2026-11-12");
    expect(line("قهوة بعد غد الساعة 5 مساء")).toBe("2026-11-09T17:00");
  });
});

describe("EC-DUE-14 · growing and sure words", () => {
  it("EC-DUE-14 a day without a time can grow; a full clock cannot", () => {
    expect(readPhrase("tue", A)?.grow).toBe(true);
    expect(readPhrase("tue 5", A)?.grow).toBe(true);
    expect(readPhrase("tue 5pm", A)?.grow).toBe(false);
    expect(readPhrase("tue 17:00", A)?.grow).toBe(false);
  });
  it("EC-DUE-14 only words that cannot be read another way are sure (auto-detect)", () => {
    const sure = (text: string): boolean[] => readDates(text, A).map((r) => r.sure);
    expect(sure("call tomorrow")).toEqual([true]);
    expect(sure("call بكرة")).toEqual([true]);
    expect(sure("meet next tue")).toEqual([true]);
    expect(sure("meet on friday")).toEqual([true]);
    expect(sure("اجتماع يوم الخميس")).toEqual([true]);
    expect(sure("call 5pm")).toEqual([true]);
    expect(sure("call tomorrow 5pm")).toEqual([true]);
    expect(sure("Tom sat down")).toEqual([false, false]);
    expect(sure("may wed")).toEqual([false]);
  });
});
