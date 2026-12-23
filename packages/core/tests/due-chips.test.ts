// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  dueMenuRows,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";
import { TextSelection } from "../src/kernel/index.ts";
import { sliceText } from "../src/paste/copy.ts";

const T = build.text;
const NOW = new Date(2026, 11, 5, 9, 0); // Saturday 2026-12-05, 09:00
const open: MuharrirEditor[] = [];
function mk(
  due: Record<string, unknown> = {},
  locale?: string,
  blocks?: JSONObject[],
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...(blocks ?? [build.tasks([false]), build.p()])),
    ...(locale ? { locale } : {}),
    features: { tag: true, due: { now: () => NOW, ...due } } as never, // as-ok: optional features off the preset
  });
  e.mount(el);
  open.push(e);
  if (!blocks) at(e, 3);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const type = (e: MuharrirEditor, text: string, meta?: Record<string, unknown>): void => {
  for (const ch of text) {
    const tr = e.tiptap.state.tr.insertText(ch);
    for (const [k, v] of Object.entries(meta ?? {})) tr.setMeta(k, v);
    e.tiptap.view.dispatch(tr);
  }
};
const at = (e: MuharrirEditor, pos: number): void => {
  const { state, view } = e.tiptap;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)));
};
/** The caret right after the first `needle` in the document. */
const caretAfter = (e: MuharrirEditor, needle: string): void => {
  let pos = -1;
  e.tiptap.state.doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text?.includes(needle))
      pos = p + node.text.indexOf(needle) + needle.length;
    return pos < 0;
  });
  at(e, pos);
};
const chips = (e: MuharrirEditor): { text: string; date: string; raw: string }[] => {
  const out: { text: string; date: string; raw: string }[] = [];
  let end = -1;
  e.tiptap.state.doc.descendants((node, pos) => {
    const m = node.marks.find((x) => x.type.name === "due");
    if (node.isText && m) {
      const last = out[out.length - 1];
      const date = String(m.attrs["date"]);
      const raw = String(m.attrs["raw"]);
      if (last && end === pos && last.date === date && last.raw === raw)
        last.text += node.text ?? "";
      else out.push({ text: node.text ?? "", date, raw });
      end = pos + node.nodeSize;
    }
    return true;
  });
  return out;
};
const key = (e: MuharrirEditor, k: string): boolean => {
  const view = e.tiptap.view;
  return (
    view.someProp(
      "handleKeyDown",
      (f) => f(view, new KeyboardEvent("keydown", { key: k })) === true,
    ) === true
  );
};
const line = (e: MuharrirEditor): string => e.tiptap.state.doc.firstChild?.textContent ?? "";

describe("EC-DUE-15 · a day that can grow takes the time typed after it", () => {
  it("EC-DUE-15 @tue then 5pm, @tom 9am, @fri at noon", () => {
    const e = mk();
    type(e, "Gym @tue ");
    expect(chips(e)).toEqual([{ text: "@tue", date: "2026-12-08", raw: "tue" }]);
    expect(e.trigger.current()).toBeNull();
    type(e, "5pm");
    expect(chips(e)[0]?.text).toBe("@tue"); // still typing the time
    type(e, " ");
    expect(chips(e)).toEqual([{ text: "@tue 5pm", date: "2026-12-08T17:00", raw: "tue 5pm" }]);
    type(e, "then @tom 9am and @fri at noon ");
    expect(chips(e).slice(1)).toEqual([
      { text: "@tom 9am", date: "2026-12-06T09:00", raw: "tom 9am" },
      { text: "@fri at noon", date: "2026-12-11T12:00", raw: "fri at noon" },
    ]);
  });

  it("EC-DUE-15 Arabic: @الخميس then ٥ العصر, @بكره ٩:٣٠", () => {
    const e = mk({}, "ar");
    type(e, "اجتماع @الخميس ٥ العصر ");
    expect(chips(e)).toEqual([
      { text: "@الخميس ٥ العصر", date: "2026-12-10T17:00", raw: "الخميس ٥ العصر" },
    ]);
    type(e, "و @بكره ٩:٣٠ ");
    expect(chips(e)[1]).toEqual({ text: "@بكره ٩:٣٠", date: "2026-12-06T09:30", raw: "بكره ٩:٣٠" });
  });
});

describe("EC-DUE-16 · words that can only be a date become a chip without @, on checklist items", () => {
  it("EC-DUE-16 English: tomorrow, next tue, on friday, 5pm; never Tom, sat, sun or tomorrow's", () => {
    const e = mk();
    type(e, "Call mom tomorrow ");
    expect(chips(e)).toEqual([{ text: "tomorrow", date: "2026-12-06", raw: "tomorrow" }]);
    type(e, "and Tom sat down on sun ");
    expect(chips(e)).toHaveLength(1);
    type(e, "meet next tue 5pm ");
    expect(chips(e)[1]).toEqual({
      text: "next tue 5pm",
      date: "2026-12-08T17:00",
      raw: "next tue 5pm",
    });
    type(e, "prep tomorrow's notes ");
    expect(chips(e)).toHaveLength(2);
  });

  it("EC-DUE-16 Arabic: بكرة, بكرا, غدا, يوم الخميس", () => {
    const e = mk({}, "ar");
    type(e, "اتصل بكرة ثم راجع غدا وقابل يوم الخميس ");
    expect(chips(e).map((c) => [c.text, c.date])).toEqual([
      ["بكرة", "2026-12-06"],
      ["غدا", "2026-12-06"],
      ["يوم الخميس", "2026-12-10"],
    ]);
  });

  it("EC-DUE-16 not in a paragraph; off when the host turns it off, live through a getter", () => {
    const p = mk({}, undefined, [build.p(T("x"))]);
    caretAfter(p, "x");
    type(p, " call tomorrow ");
    expect(chips(p)).toEqual([]);
    let on = false;
    const e = mk({ autoDetect: () => on });
    type(e, "call tomorrow ");
    expect(chips(e)).toEqual([]);
    on = true;
    type(e, "or tomorrow ");
    expect(chips(e).map((c) => c.text)).toEqual(["tomorrow"]);
    expect(line(e)).toBe("call tomorrow or tomorrow ");
  });
});

describe("EC-DUE-17 · Backspace right after a chip is made turns it back into text", () => {
  it("EC-DUE-17 @ chip and auto chip: the space goes, the words stay text, a new space keeps them text", () => {
    const e = mk();
    type(e, "Essay @tomorrow ");
    expect(chips(e)).toHaveLength(1);
    expect(key(e, "Backspace")).toBe(true);
    expect(chips(e)).toEqual([]);
    expect(line(e)).toBe("Essay @tomorrow");
    type(e, " ok ");
    expect(chips(e)).toEqual([]);
    type(e, "call tomorrow ");
    expect(key(e, "Backspace")).toBe(true);
    expect(chips(e)).toEqual([]);
    type(e, " ");
    expect(chips(e)).toEqual([]);
    expect(line(e)).toBe("Essay @tomorrow ok call tomorrow ");
  });

  it("EC-DUE-17 Undo after the revert brings the chip back", () => {
    const e = mk();
    type(e, "call tomorrow ");
    expect(key(e, "Backspace")).toBe(true);
    e.commands.undo();
    expect(chips(e).map((c) => c.text)).toEqual(["tomorrow"]);
    expect(line(e)).toBe("call tomorrow ");
  });

  it("EC-DUE-17 later, Backspace or Delete takes the whole chip, and Undo brings it back", () => {
    const e = mk();
    type(e, "Essay @tomorrow done");
    caretAfter(e, "@tomorrow");
    expect(key(e, "Backspace")).toBe(true);
    expect(line(e)).toBe("Essay  done");
    e.commands.undo();
    expect(chips(e).map((c) => c.text)).toEqual(["@tomorrow"]);
    caretAfter(e, "Essay ");
    expect(key(e, "Delete")).toBe(true);
    expect(line(e)).toBe("Essay  done");
  });
});

describe("EC-DUE-18 · Escape leaves the words as text", () => {
  it("EC-DUE-18 a closed @ menu never becomes a chip, in English and Arabic", () => {
    const e = mk();
    type(e, "Essay @tom");
    e.trigger.close();
    type(e, " and more ");
    expect(chips(e)).toEqual([]);
    const a = mk({}, "ar");
    type(a, "مقال @بكرة");
    a.trigger.close();
    type(a, " ");
    expect(chips(a)).toEqual([]);
  });
});

describe("EC-DUE-19 · a time is stored as local wall time and handed to the label", () => {
  it("EC-DUE-19 <time datetime> keeps YYYY-MM-DDTHH:mm; the label sees it", () => {
    const seen: string[] = [];
    const e = mk({
      label: (date: string) => {
        seen.push(date);
        return `L ${date}`;
      },
    });
    type(e, "Gym @tue 5pm ");
    const time = e.tiptap.view.dom.querySelector("time.muharrir-due");
    expect(time?.getAttribute("datetime")).toBe("2026-12-08T17:00");
    expect(time?.querySelector("[data-label]")?.getAttribute("data-label")).toBe(
      "L 2026-12-08T17:00",
    );
    expect(seen).toContain("2026-12-08T17:00");
  });

  it("EC-DUE-19 load keeps a time value and drops a broken one", () => {
    const chip = (date: string): JSONObject =>
      build.tasks([false, build.text("@x", { type: "due", attrs: { date, raw: "x" } })]);
    expect(chips(mk({}, undefined, [chip("2026-12-08T17:00")]))[0]?.date).toBe("2026-12-08T17:00");
    expect(chips(mk({}, undefined, [chip("2026-12-08T25:00")]))).toEqual([]);
  });
});

describe("EC-DUE-20 · updateDue rewrites a chip from the date popover", () => {
  it("EC-DUE-20 the date and the words change together; null takes the chip away", () => {
    const e = mk();
    type(e, "Essay @tomorrow ok");
    caretAfter(e, "Essay ");
    const pos = e.tiptap.state.selection.from;
    expect(e.commands.updateDue({ at: pos, date: "2026-12-10T09:30" })).toBe(true);
    expect(chips(e)).toEqual([
      { text: "@2026-12-10 09:30", date: "2026-12-10T09:30", raw: "2026-12-10 09:30" },
    ]);
    caretAfter(e, "ok");
    type(e, "!");
    expect(chips(e)[0]?.date).toBe("2026-12-10T09:30"); // its words read back the same
    expect(e.commands.updateDue({ at: pos, date: null })).toBe(true);
    expect(chips(e)).toEqual([]);
    expect(e.commands.updateDue({ at: pos, date: "2026-12-10" })).toBe(false);
  });
});

describe("EC-DUE-21 · copy keeps chips inside the editor and reads the label elsewhere", () => {
  it("EC-DUE-21 plain text is the label with one; the words without", () => {
    const e = mk({ label: (date: string) => (date === "2026-12-06" ? "Tomorrow" : date) });
    type(e, "Essay @tomorrow ");
    const first = (ed: MuharrirEditor): string => {
      const { doc } = ed.tiptap.state;
      return sliceText(doc.slice(0, doc.firstChild?.nodeSize ?? 0));
    };
    expect(first(e)).toBe("Essay Tomorrow ");
    const plain = mk();
    type(plain, "Essay @tomorrow ");
    expect(first(plain)).toBe("Essay @tomorrow ");
  });
});

describe("EC-DUE-22 · arrows step over a chip in the line's direction", () => {
  it("EC-DUE-22 right to left: ArrowLeft moves forward over the chip, ArrowRight back", () => {
    const e = mk({}, "ar");
    type(e, "مقال @بكرة تم");
    caretAfter(e, "مقال ");
    const from = e.tiptap.state.selection.from;
    const block = e.tiptap.view.dom.querySelector("p");
    if (block instanceof HTMLElement) block.style.direction = "rtl";
    expect(key(e, "ArrowLeft")).toBe(true);
    expect(e.tiptap.state.selection.from).toBe(from + "@بكرة".length);
    expect(key(e, "ArrowRight")).toBe(true);
    expect(e.tiptap.state.selection.from).toBe(from);
  });
});

describe("EC-DUE-23 · an IME composition never turns into a chip midway", () => {
  it("EC-DUE-23 while composing nothing is made; the next plain key makes it", () => {
    const e = mk({}, "ar");
    type(e, "اتصل بكرة ", { composition: 1 });
    expect(chips(e)).toEqual([]);
    type(e, "ا");
    expect(chips(e).map((c) => c.text)).toEqual(["بكرة"]);
  });
});

describe("EC-DUE-24 · the @ menu's rows: a live preview, then quick picks narrowed by the words", () => {
  it("EC-DUE-24 empty, tom, tue 5pm, Arabic, and 12/10 in an unknown and a known order", () => {
    const e = mk();
    const rows = (q: string, ed = e): string[] =>
      (dueMenuRows(ed.tiptap.state, q) ?? []).map((r) => `${r.label}|${r.value}|${r.raw}`);
    // On a Saturday the weekend is today and next week starts tomorrow: one row per day, and the next days fill in.
    expect(rows("")).toEqual([
      "Today|2026-12-05|today",
      "Tomorrow|2026-12-06|tomorrow",
      "Monday|2026-12-07|day after tomorrow",
      "Tuesday|2026-12-08|tuesday",
    ]);
    expect(rows("tom")[0]).toBe("Tomorrow|2026-12-06|tom");
    expect(rows("tue 5pm")[0]).toBe("Tuesday|2026-12-08T17:00|tue 5pm");
    expect(rows("th")).toEqual(["Thursday|2026-12-10|thursday"]);
    expect(rows("12/10").map((r) => r.split("|")[1])).toEqual(["2027-10-12", "2026-12-10"]);
    const gb = mk({ dateOrder: "dmy" });
    expect(rows("12/10", gb).map((r) => r.split("|")[1])).toEqual(["2027-10-12"]);
    const ar = mk({}, "ar");
    expect(rows("بكرا", ar)[0]).toBe("غدا|2026-12-06|بكرا");
    // Arabic weeks end on Friday and Saturday: the weekend is next Friday.
    expect(rows("", ar).map((r) => r.split("|")[2])).toEqual([
      "اليوم",
      "بكرة",
      "نهاية الأسبوع",
      "بعد بكرة",
    ]);
  });

  it("EC-DUE-24 the dates are written in the host's locale (its digits), the editor's language otherwise", () => {
    const plain = mk({}, "ar");
    expect(dueMenuRows(plain.tiptap.state, "")?.[0]?.lang).toBe("ar");
    let digits = "ar-u-nu-arab";
    const arab = mk({ dateLocale: () => digits }, "ar");
    expect(dueMenuRows(arab.tiptap.state, "")?.[0]?.lang).toBe("ar-u-nu-arab");
    const detail = (): string => dueMenuRows(arab.tiptap.state, "")?.[0]?.detail ?? "";
    expect(detail()).toContain("٥");
    digits = "ar-u-nu-latn"; // a getter follows the setting
    expect(detail()).toContain("5");
  });
});
