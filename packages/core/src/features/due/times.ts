/** Clock times of the due reader (chunk): "5pm", "9:30", "٥ م", and "in 2 hours" / "بعد ساعتين". */
import { num } from "./days.ts";
import { AM } from "./lexicon.ts";

const AM_TEST = new RegExp(`^(?:${AM})$`, "iu");
/** Minutes past midnight of a clock time; a bare 1 to 6 is afternoon, 7 to 11 morning. */
export function clock(
  hourRaw: string,
  minute: number,
  meridiem: string | undefined,
): number | null {
  const hour = Number(hourRaw);
  if (!Number.isInteger(hour) || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    return ((hour % 12) + (AM_TEST.test(meridiem) ? 0 : 12)) * 60 + minute;
  }
  if (hour > 23) return null;
  if (hourRaw.length === 2 && hourRaw.startsWith("0")) return hour * 60 + minute;
  if (hour === 0 || hour >= 12) return hour * 60 + minute;
  return (hour <= 6 ? hour + 12 : hour) * 60 + minute;
}
/** Minutes from now of "in 2 hours", "in half an hour", "بعد ساعتين", "بعد ربع ساعة"; `null` when not a count. */
export function relativeMinutes(m: RegExpExecArray): number | null {
  if (m[2]) {
    const c = m[1];
    const count = c ? (/^half/u.test(c) ? 0.5 : num(c)) : 1;
    if (!count) return null;
    return Math.round(count * (/^h/u.test(m[2]) ? 60 : 1));
  }
  const unit = m[4] ?? "";
  const n = m[3] ? num(m[3]) : 1;
  if (!n) return null;
  if (unit === "ساعتين") return 120;
  if (unit === "دقيقتين") return 2;
  if (/^(نص|نصف)/u.test(unit)) return 30;
  if (/^ربع/u.test(unit)) return 15;
  return /^ساع/u.test(unit) ? n * 60 : n;
}
