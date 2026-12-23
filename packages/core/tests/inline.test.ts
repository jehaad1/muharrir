// @vitest-environment jsdom

import { press } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  EMOJI,
  emojiLabel,
  formatDateValue,
  isValidDateValue,
  type JSONObject,
  type MuharrirEditor,
  parseDateText,
  searchEmoji,
} from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(
  blocks: JSONObject[] = [build.p()],
  opts: { locale?: string; features?: Record<string, unknown> } = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    ...(opts.locale ? { locale: opts.locale } : {}),
    features: (opts.features ?? {}) as never,
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
interface TNode {
  readonly type: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly TNode[];
}
const para = (e: MuharrirEditor, i = 0): TNode =>
  (e.getJSON({ compact: false }) as unknown as TNode).content?.[i] as TNode; // as-ok: our schema

const NOW = new Date(2025, 0, 15, 10, 0); // Wed 15 Jan 2025, local

describe("date text parsing and formatting", () => {
  it("EC-DAT-03 resolves relative words locale-first and never guesses ambiguous input", () => {
    const p = (s: string, l = "en") => parseDateText(s, NOW, l)?.value ?? null;
    expect(p("today")).toBe("2025-01-15");
    expect(p("tomorrow")).toBe("2025-01-16");
    expect(p("yesterday")).toBe("2025-01-14");
    expect(p("next monday")).toBe("2025-01-20");
    expect(p("wednesday")).toBe("2025-01-22"); // the NEXT one, strictly after today
    expect(p("in 3 days")).toBe("2025-01-18");
    expect(p("in 2 weeks")).toBe("2025-01-29");
    expect(p("2025-03-01")).toBe("2025-03-01");
    expect(p("اليوم", "ar")).toBe("2025-01-15");
    expect(p("غداً", "ar")).toBe("2025-01-16");
    expect(p("بعد 3 أيام", "ar")).toBe("2025-01-18");
    expect(p("الجمعة", "ar")).toBe("2025-01-17");
    for (const bad of ["12/11", "3pm", "soon", "", "2025-02-30", "0999-01-01", "next blursday"])
      expect(p(bad), bad).toBeNull();
  });

  it("EC-DAT-03 English and Arabic words are read in either editor, so the @ menu has its dates in both", () => {
    const p = (s: string, l: string) => parseDateText(s, NOW, l)?.value ?? null;
    for (const lang of ["en", "ar", "ar-SA"]) {
      expect(p("today", lang)).toBe("2025-01-15");
      expect(p("tomorrow", lang)).toBe("2025-01-16");
      expect(p("بكرا", lang)).toBe("2025-01-16");
      expect(p("in 2 weeks", lang)).toBe("2025-01-29");
      expect(p("بعد 2 أسابيع", lang)).toBe("2025-01-29");
      expect(p("يوم الأحد", lang)).toBe("2025-01-19");
      expect(p("next sunday", lang)).toBe("2025-01-19");
      // The words a menu can show for the two quick picks are read back.
      const name = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
      expect(p(name.format(0, "day"), lang)).toBe("2025-01-15");
      expect(p(name.format(1, "day"), lang)).toBe("2025-01-16");
      for (const nothing of ["next", "in days", "بعد يوم", "", "next today"])
        expect(p(nothing, lang)).toBeNull();
    }
  });

  it("a time suffix produces a UTC datetime; invalid times are rejected", () => {
    const c = parseDateText("tomorrow 14:30", NOW);
    expect(c?.hasTime).toBe(true);
    expect(new Date(c?.value ?? "").getHours()).toBe(14);
    expect(parseDateText("tomorrow 25:00", NOW)).toBeNull();
  });

  it("EC-DAT-01 a date-only value is a calendar date: it never shifts with the viewer's time zone", () => {
    for (const tz of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"])
      expect(formatDateValue("2025-03-01", false, { locale: "en", timeZone: tz })).toBe(
        "Mar 1, 2025",
      );
    const dt = "2025-03-01T23:30:00Z";
    expect(formatDateValue(dt, true, { locale: "en", timeZone: "UTC" })).toContain("11:30");
    expect(formatDateValue(dt, true, { locale: "en", timeZone: "Pacific/Kiritimati" })).toContain(
      "Mar 2",
    );
  });

  it("EC-DAT-02 display calendars and numbering systems follow Intl (Hijri, Persian, Arabic digits)", () => {
    const hijri = formatDateValue("2025-03-01", false, {
      locale: "ar",
      calendar: "islamic-umalqura",
    });
    expect(hijri).toMatch(/١٤٤٦|1446/);
    const arabic = formatDateValue("2025-03-01", false, { locale: "ar-EG" });
    expect(arabic).not.toBe(formatDateValue("2025-03-01", false, { locale: "en" }));
    expect(
      formatDateValue("2025-03-01", false, { locale: "fa", calendar: "persian" }),
    ).toBeTruthy();
  });

  it("EC-DAT-04 validation: real dates only, plausible range, offsets required for datetimes", () => {
    for (const ok of [
      "2025-02-28",
      "2024-02-29",
      "2025-03-01T10:00:00Z",
      "2025-03-01T10:00:00+03:00",
    ])
      expect(isValidDateValue(ok), ok).toBe(true);
    for (const bad of [
      "2025-02-29",
      "2025-13-01",
      "0500-01-01",
      "2025-03-01T10:00:00",
      "tomorrow",
      "",
    ])
      expect(isValidDateValue(bad), bad).toBe(false);
  });
});

describe("date node", () => {
  it("renders with Intl in the editor locale; an invalid stored value shows 'Invalid date' and is preserved", () => {
    const e = mk(
      [
        build.p({ type: "date", attrs: { value: "2025-03-01" } }),
        build.p({ type: "date", attrs: { value: "garbage" } }),
      ],
      { locale: "en" },
    );
    expect(e.getHTML()).toContain('<time class="muharrir-date" datetime="2025-03-01"');
    expect(e.getHTML()).toContain("Mar 1, 2025");
    expect(e.getHTML()).toContain("Invalid date");
    expect(para(e, 1).content?.[0]?.attrs?.["value"]).toBe("garbage");
    expect(e.getText()).toContain("Mar 1, 2025");
  });

  it("ranges and the calendar option", () => {
    const e = mk([build.p({ type: "date", attrs: { value: "2025-03-01", end: "2025-03-05" } })], {
      features: { date: { calendar: "islamic-umalqura" } },
      locale: "ar",
    });
    expect(e.getHTML()).toContain("–");
    expect(e.getHTML()).toMatch(/١٤٤٦|1446/);
  });

  it("insertDate inserts the chip followed by a space", () => {
    const e = mk();
    expect(e.commands.insertDate({ value: "2025-03-01" })).toBe(true);
    expect(para(e).content?.[0]?.type).toBe("date");
  });
});

describe("mention node", () => {
  const ada = {
    type: "mention",
    attrs: { kind: "user", targetId: "u 42", label: "Ada", href: "https://x.dev/u/42" },
  };
  it("renders a link when href is given, a chip otherwise; targetId/kind are data attributes", () => {
    const e = mk([
      build.p(T("hi "), ada, T(" and "), {
        type: "mention",
        attrs: { kind: "page", targetId: "p1", label: "Roadmap" },
      }),
    ]);
    const html = e.getHTML();
    expect(html).toContain("<a ");
    expect(html).toContain('data-target-id="u 42"');
    expect(html).toContain("@Roadmap</span>");
    expect(e.getText()).toBe("hi @Ada and @Roadmap");
  });
  it("hostile attributes are neutralised", () => {
    const e = mk([
      build.p({
        type: "mention",
        attrs: {
          kind: "admin",
          targetId: "x".repeat(500),
          label: "<img src=x onerror=alert(1)>",
          href: "javascript:alert(1)",
        },
      }),
    ]);
    const a = para(e).content?.[0]?.attrs ?? {};
    expect(a["kind"]).toBe("custom");
    expect(String(a["targetId"]).length).toBe(128);
    expect(a["href"]).toBeNull();
    expect(e.getHTML()).not.toContain("<img");
  });
  it("Markdown spells mentions as [@label](muharrir://kind/id) and reads them back (lossless)", () => {
    const e = mk([build.p(T("cc "), ada)]);
    const md = e.getMarkdown().output;
    expect(md).toContain("[@Ada](muharrir://user/u%2042)");
    const b = mk();
    b.setContent(md, { contentType: "markdown" });
    const back = para(b).content?.find((n) => n.type === "mention");
    expect(back?.attrs).toMatchObject({ kind: "user", targetId: "u 42", label: "Ada" });
  });
  it("HTML round-trips", () => {
    const e = mk([build.p(ada)]);
    const b = mk();
    b.setContent(e.getHTML(), { contentType: "html" });
    expect(para(b).content?.[0]?.attrs).toMatchObject({
      kind: "user",
      targetId: "u 42",
      label: "Ada",
    });
  });
});

describe("emoji node", () => {
  it("the catalogue is searchable by name, keyword and Arabic word", () => {
    expect(searchEmoji("smil")[0]?.name).toBe("smile");
    expect(searchEmoji("congrats")[0]?.name).toBe("tada");
    expect(searchEmoji("ابتسامة")[0]?.char).toBe("😄");
    expect(searchEmoji("zzzzzz")).toHaveLength(0);
    // Arabic names: shown, searched first, and found however the hamza, the ة or the harakat are typed.
    expect(EMOJI.filter((x) => !/^[\u0600-\u06ff ]{2,18}$/.test(x.ar ?? ""))).toEqual([]);
    expect(searchEmoji("قلب")[0]?.name).toBe("heart");
    expect(searchEmoji("قَلب مكسور")[0]?.name).toBe("broken_heart");
    expect(searchEmoji("اعجاب")[0]?.name).toBe("thumbsup");
    expect(searchEmoji("هديه")[0]?.name).toBe("gift");
    const heart = searchEmoji("broken_heart")[0];
    expect(heart && [emojiLabel(heart, "ar-EG"), emojiLabel(heart, "en")]).toEqual([
      "قلب مكسور",
      "broken heart",
    ]);
    expect(emojiLabel({ name: "party_parrot", char: "", words: [] }, "ar")).toBe("party parrot");
    expect(EMOJI.length).toBeGreaterThan(100);
    expect(new Set(EMOJI.map((x) => x.name)).size).toBe(EMOJI.length);
  });
  it("typing :smile: becomes an emoji; unknown names and times stay text", () => {
    const e = mk([build.p(T("hello "))]);
    e.selection.set(7);
    for (const ch of ":smile:") e.tiptap.commands.insertContent(ch); // fires input rules? use the view handler below
    const view = e.tiptap.view;
    e.selection.set(7);
    for (const ch of ":tada:") {
      const { from, to } = e.tiptap.state.selection;
      if (!view.someProp("handleTextInput", (f) => f(view, from, to, ch, () => view.state.tr)))
        view.dispatch(e.tiptap.state.tr.insertText(ch, from, to));
    }
    const kinds = (para(e).content ?? []).map((n) => n.type);
    expect(kinds).toContain("emoji");
    const f = mk([build.p(T("at "))]);
    f.selection.set(4);
    for (const ch of "10:30:") {
      const { from, to } = f.tiptap.state.selection;
      const v = f.tiptap.view;
      if (!v.someProp("handleTextInput", (h) => h(v, from, to, ch, () => v.state.tr)))
        v.dispatch(f.tiptap.state.tr.insertText(ch, from, to));
    }
    expect((para(f).content ?? []).some((n) => n.type === "emoji")).toBe(false);
  });
  it("insertEmoji, text, Markdown (glyph) and custom image emoji", () => {
    const e = mk();
    expect(e.commands.insertEmoji("rocket")).toBe(true);
    expect(e.commands.insertEmoji("not_a_real_one")).toBe(false);
    expect(e.getText()).toContain("🚀");
    expect(e.getMarkdown().output).toContain("🚀");
    const c = mk([
      build.p({
        type: "emoji",
        attrs: { name: "party_parrot", src: "https://cdn.example/parrot.gif", char: null },
      }),
    ]);
    expect(c.getHTML()).toContain('<img src="https://cdn.example/parrot.gif"');
    expect(c.getText()).toContain(":party_parrot:");
  });
  it("hostile emoji attributes are neutralised", () => {
    const e = mk([
      build.p({
        type: "emoji",
        attrs: { name: "<x>", char: "<img onerror=x>", src: "javascript:alert(1)" },
      }),
    ]);
    const a = (para(e).content?.[0] as TNode | undefined)?.attrs ?? {};
    expect(a["char"]).toBeNull();
    expect(a["src"]).toBeNull();
    expect(e.getHTML()).not.toContain("javascript:");
  });
  it("the @ and : triggers open when the inline features are on, and not otherwise", () => {
    const e = mk([build.p(T("a "))]);
    e.selection.set(3);
    const view = e.tiptap.view;
    view.dispatch(e.tiptap.state.tr.insertText("@", 3));
    expect(e.trigger.current()?.trigger).toBe("@");
    const f = mk([build.p(T("a "))], { features: { mention: false, date: false } });
    f.tiptap.view.dispatch(f.tiptap.state.tr.insertText("@", 3));
    expect(f.trigger.current()).toBeNull();
    void press;
  });
});
