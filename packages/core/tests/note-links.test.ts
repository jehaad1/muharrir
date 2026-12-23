// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { readPhrase } from "../src/features/due/parse.ts";
import {
  build,
  createEditor,
  findTags,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";
import { TextSelection } from "../src/kernel/index.ts";

const T = build.text;
const NOW = new Date(2026, 11, 5, 9, 0); // Saturday
const open: MuharrirEditor[] = [];
function mk(
  blocks: JSONObject[],
  features: Record<string, unknown> = {},
  locale?: string,
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    ...(locale ? { locale } : {}),
    features: { tag: true, due: { now: () => NOW }, noteLink: true, ...features } as never,
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

/** Type text one character at a time at the caret, like a keyboard. */
const type = (e: MuharrirEditor, text: string): void => {
  for (const ch of text) e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(ch));
};
/** Put the caret at the end of the first textblock whose text contains `needle` (after it). */
const caretAfter = (e: MuharrirEditor, needle: string): void => {
  let at = -1;
  e.tiptap.state.doc.descendants((node, pos) => {
    if (at >= 0) return false;
    if (node.isText && node.text?.includes(needle))
      at = pos + (node.text.indexOf(needle) + needle.length);
    return true;
  });
  const { state, view } = e.tiptap;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
};
const caretTo = (e: MuharrirEditor, pos: number): void => {
  const { state, view } = e.tiptap;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)));
};
/** Every run of text with a mark of `name`: its text and attributes. */
const marked = (
  e: MuharrirEditor,
  name: string,
): { text: string; attrs: Record<string, unknown> }[] => {
  const out: { text: string; attrs: Record<string, unknown> }[] = [];
  e.tiptap.state.doc.descendants((node) => {
    const mark = node.marks.find((m) => m.type.name === name);
    if (node.isText && mark) {
      const last = out[out.length - 1];
      if (last && JSON.stringify(last.attrs) === JSON.stringify(mark.attrs))
        last.text += node.text ?? "";
      else out.push({ text: node.text ?? "", attrs: { ...mark.attrs } });
    }
    return true;
  });
  return out;
};
const blockIds = (e: MuharrirEditor): string[] => {
  const ids: string[] = [];
  e.tiptap.state.doc.descendants((node) => {
    if (node.isTextblock && typeof node.attrs["id"] === "string") ids.push(node.attrs["id"]);
    return true;
  });
  return ids;
};

describe("EC-TAG-01 · tags in text: Arabic, nested, never mid-word", () => {
  it("EC-TAG-01 finds tags after a space or the start, with letters first", () => {
    const names = findTags("#bio and #uni/biology, #مراجعة؛ و#اختبار C#x a#b #1x (#draft-) #").map(
      (t) => t.name,
    );
    expect(names).toEqual(["bio", "uni/biology", "مراجعة", "اختبار", "draft"]);
    expect(findTags("see #tag")).toEqual([{ from: 4, to: 8, name: "tag" }]);
  });
});

describe("EC-TAG-02 · a typed tag is marked once the word is finished", () => {
  it("EC-TAG-02 no mark while typing, the mark after a space", () => {
    const e = mk([build.p()]);
    type(e, "study #bio");
    expect(marked(e, "tag")).toEqual([]);
    type(e, " now");
    expect(marked(e, "tag")).toEqual([{ text: "#bio", attrs: { name: "bio" } }]);
    expect(e.getHTML()).toContain('class="muharrir-tag"');
  });

  it("EC-TAG-02 leaving the block finishes a tag at its end", () => {
    const e = mk([build.p(), build.p(T("next"))]);
    caretTo(e, 1);
    type(e, "#مراجعة");
    expect(marked(e, "tag")).toEqual([]);
    caretAfter(e, "next");
    expect(marked(e, "tag")).toEqual([{ text: "#مراجعة", attrs: { name: "مراجعة" } }]);
  });
});

describe("EC-TAG-03 · an edited tag follows its text", () => {
  it("EC-TAG-03 renaming in place and breaking the tag update the mark", () => {
    const e = mk([build.p()]);
    type(e, "#bio done");
    caretAfter(e, "#bio");
    type(e, "logy");
    caretAfter(e, "done");
    expect(marked(e, "tag")).toEqual([{ text: "#biology", attrs: { name: "biology" } }]);
    caretAfter(e, "#");
    type(e, " ");
    caretAfter(e, "done");
    expect(marked(e, "tag")).toEqual([]);
  });
});

describe("EC-TAG-04 · code is never tagged", () => {
  it("EC-TAG-04 code blocks and inline code stay plain", () => {
    const e = mk([build.code(null, ""), build.p(T("a "), T("#css", build.marks.code()), T(" b"))]);
    caretTo(e, 1);
    type(e, "#include x");
    caretAfter(e, " b");
    type(e, " c");
    expect(marked(e, "tag")).toEqual([]);
  });
});

describe("EC-TAG-05 · opening a tag", () => {
  it("EC-TAG-05 Ctrl/Cmd-click and Mod-Alt-T open it; a plain click while editing places the caret", () => {
    const openTag = vi.fn();
    const e = mk([build.p()], { tag: { open: openTag } });
    type(e, "#uni/bio x");
    const span = e.tiptap.view.dom.querySelector(".muharrir-tag");
    expect(span?.getAttribute("data-tag")).toBe("uni/bio");
    span?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(openTag).not.toHaveBeenCalled();
    span?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
    );
    expect(openTag).toHaveBeenCalledWith("uni/bio");
    caretTo(e, 3);
    expect(e.commands.openTag()).toBe(true);
    expect(openTag).toHaveBeenCalledTimes(2);
  });
});

describe("EC-DUE-01 · due words in English and Arabic", () => {
  it.each([
    ["tomorrow", "2026-12-06"],
    ["بكرة", "2026-12-06"],
    ["2026-12-10", "2026-12-10"],
    ["next friday", "2026-12-11"],
    ["بعد 3 أيام", "2026-12-08"],
  ])("EC-DUE-01 @%s", (words, date) => {
    const ctx = { now: NOW, weekStart: 0, workweek: [1, 2, 3, 4, 5], order: null };
    expect(readPhrase(`${words} rest`, ctx)).toMatchObject({ text: words, value: date });
  });

  it("EC-DUE-01 names and unknown words are not due dates; a day and its time are one", () => {
    const e = mk([build.tasks([false]), build.p()]);
    caretTo(e, 3);
    type(e, "ask @ali and mail a@b.c ");
    expect(marked(e, "due")).toEqual([]);
    type(e, "call @friday at noon ");
    expect(marked(e, "due")).toEqual([
      { text: "@friday at noon", attrs: { date: "2026-12-11T12:00", raw: "friday at noon" } },
    ]);
  });
});

describe("EC-DUE-02 · @date on a checklist item becomes a due mark", () => {
  it("EC-DUE-02 typed in a task it is marked once finished; in a paragraph it stays text", () => {
    const e = mk([build.tasks([false]), build.p()]);
    caretTo(e, 3);
    type(e, "Essay @tomorrow");
    expect(marked(e, "due")).toEqual([]);
    type(e, " ");
    expect(marked(e, "due")).toEqual([
      { text: "@tomorrow", attrs: { date: "2026-12-06", raw: "tomorrow" } },
    ]);
    const time = e.tiptap.view.dom.querySelector("time.muharrir-due");
    expect(time?.getAttribute("datetime")).toBe("2026-12-06");
    expect(time?.getAttribute("title")).toBeTruthy();
    caretTo(e, e.tiptap.state.doc.content.size - 1);
    type(e, "see @tomorrow ok");
    expect(marked(e, "due")).toHaveLength(1);
  });

  it("EC-DUE-02 a due date and a tag keep their own direction inside text of the other one", () => {
    const e = mk([build.tasks([false]), build.p()], {}, "ar");
    caretTo(e, 3);
    type(e, "حل الأسئلة @2026-12-10 أو @بكرة ثم #exam و#مراجعة ");
    const dirs = [...e.tiptap.view.dom.querySelectorAll(".muharrir-due, .muharrir-tag")].map(
      (el) => `${el.textContent}:${el.getAttribute("dir")}`,
    );
    // A due chip reads in its own words' direction (`dir="auto"`); a tag is set from its first letter.
    expect(dirs).toEqual(["@2026-12-10:auto", "@بكرة:auto", "#exam:ltr", "#مراجعة:rtl"]);
  });
});

describe("EC-DUE-03 · the day is fixed when written", () => {
  it("EC-DUE-03 later edits keep the day while the words stay; changed words are read again", () => {
    let now = NOW;
    const e = mk([build.tasks([false])], { due: { now: () => now } });
    caretTo(e, 3);
    type(e, "Read @tomorrow ");
    now = new Date(2026, 11, 9, 9, 0);
    type(e, "chapter 2");
    expect(marked(e, "due")[0]?.attrs).toEqual({ date: "2026-12-06", raw: "tomorrow" });
    caretAfter(e, "@tomorrow");
    for (let i = 0; i < "tomorrow".length; i++)
      e.tiptap.view.dispatch(
        e.tiptap.state.tr.delete(e.tiptap.state.selection.from - 1, e.tiptap.state.selection.from),
      );
    type(e, "2026-12-20");
    caretAfter(e, "chapter 2");
    expect(marked(e, "due")).toEqual([
      { text: "@2026-12-20", attrs: { date: "2026-12-20", raw: "2026-12-20" } },
    ]);
  });
});

describe("EC-DUE-04 · insertDue", () => {
  it("EC-DUE-04 inserts a due date on a task and refuses outside one", () => {
    const e = mk([build.tasks([false, T("Plan")]), build.p(T("text"))]);
    caretAfter(e, "Plan");
    expect(e.commands.insertDue({ date: "2026-12-24", raw: "christmas eve" })).toBe(true);
    expect(marked(e, "due")).toEqual([
      { text: "@christmas eve", attrs: { date: "2026-12-24", raw: "christmas eve" } },
    ]);
    caretAfter(e, "text");
    expect(e.commands.insertDue()).toBe(false);
  });
});

describe("EC-DUE-06 · a host's label draws the chip; the text stays as typed", () => {
  it("EC-DUE-06 the chip shows the label, keeps <time datetime>, and Markdown keeps the words", () => {
    const e = mk([build.tasks([false]), build.p()], {
      due: { now: () => NOW, label: (date: string) => (date === "2026-12-06" ? "Tomorrow" : date) },
    });
    caretTo(e, 3);
    type(e, "Essay @tomorrow ");
    const time = e.tiptap.view.dom.querySelector("time.muharrir-due");
    expect(time?.getAttribute("datetime")).toBe("2026-12-06");
    const words = time?.querySelector(".muharrir-due__words");
    expect(words?.getAttribute("data-label")).toBe("Tomorrow");
    expect(time?.textContent).toBe("@tomorrow");
    expect(e.getMarkdown().output).toContain("@tomorrow");
    type(e, "and @2026-12-10 ");
    const labels = [...e.tiptap.view.dom.querySelectorAll(".muharrir-due__words[data-label]")].map(
      (el) => el.getAttribute("data-label"),
    );
    expect(labels).toEqual(["Tomorrow", "2026-12-10"]);
  });

  it("EC-DUE-06 Backspace after a labeled chip takes the whole chip; an arrow steps over it", () => {
    const e = mk([build.tasks([false]), build.p()], {
      due: { now: () => NOW, label: () => "Tomorrow" },
    });
    caretTo(e, 3);
    type(e, "Essay @tomorrow ");
    const view = e.tiptap.view;
    const key = (k: string): boolean =>
      view.someProp(
        "handleKeyDown",
        (f) => f(view, new KeyboardEvent("keydown", { key: k })) === true,
      ) === true;
    caretAfter(e, "@tomorrow");
    expect(key("ArrowLeft")).toBe(true);
    expect(
      view.state.doc.textBetween(view.state.selection.from - 6, view.state.selection.from),
    ).toBe("Essay ");
    caretAfter(e, "@tomorrow");
    expect(key("Backspace")).toBe(true);
    expect(marked(e, "due")).toEqual([]);
    expect(e.getText()).toContain("Essay  ");
  });
});

describe("EC-DUE-07 · refreshDue draws every chip again", () => {
  it("EC-DUE-07 a new answer from the label (midnight, a new date style) shows after refreshDue", () => {
    let style = "short";
    const e = mk([build.tasks([false]), build.p()], {
      due: { now: () => NOW, label: (date: string) => `${style}:${date}` },
    });
    caretTo(e, 3);
    type(e, "Essay @2026-12-10 ");
    const label = (): string | null | undefined =>
      e.tiptap.view.dom.querySelector(".muharrir-due__words")?.getAttribute("data-label");
    expect(label()).toBe("short:2026-12-10");
    style = "long";
    expect(e.commands.refreshDue()).toBe(true);
    expect(label()).toBe("long:2026-12-10");
  });
});

describe("EC-DUE-08 · insertDue writes the words it is given; without words, the day", () => {
  it("EC-DUE-08 the text and raw are the words picked, or the ISO day", () => {
    const e = mk([build.tasks([false, T("Plan")])]);
    caretAfter(e, "Plan");
    expect(e.commands.insertDue()).toBe(true);
    expect(marked(e, "due")).toEqual([
      { text: "@2026-12-05", attrs: { date: "2026-12-05", raw: "2026-12-05" } },
    ]);
    // The caret is after the chip's space. A pick from the @ menu writes its words, and `raw` keeps them.
    expect(e.commands.insertDue({ date: "2026-12-06T17:00", text: "tomorrow 5pm" })).toBe(true);
    expect(marked(e, "due")[1]).toEqual({
      text: "@tomorrow 5pm",
      attrs: { date: "2026-12-06T17:00", raw: "tomorrow 5pm" },
    });
  });
});

describe("EC-DUE-09 · typed words are stored as typed, with their value", () => {
  it("EC-DUE-09 @بكرة and @بكرا ٥ العصر keep their words as raw", () => {
    const e = mk([build.tasks([false]), build.p()], {}, "ar");
    caretTo(e, 3);
    type(e, "مهمة @بكرة ثم @بكرا ٥ العصر ");
    expect(marked(e, "due")).toEqual([
      { text: "@بكرة", attrs: { date: "2026-12-06", raw: "بكرة" } },
      { text: "@بكرا ٥ العصر", attrs: { date: "2026-12-06T17:00", raw: "بكرا ٥ العصر" } },
    ]);
  });
});

describe("EC-DUE-10 · the @ menu ends when its words become a due chip", () => {
  /** The task items' texts. */
  const items = (e: MuharrirEditor): string[] => {
    const out: string[] = [];
    e.tiptap.state.doc.descendants((n) => {
      if (n.type.name === "taskItem") out.push(n.textContent);
      return true;
    });
    return out;
  };
  const enter = (e: MuharrirEditor): void => {
    e.tiptap.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  };

  it("EC-DUE-10 @tomorrow and a space close the trigger, so Enter makes a new checklist item", () => {
    const e = mk([build.tasks([false]), build.p()]);
    caretTo(e, 3);
    type(e, "Essay @tomorrow");
    expect(e.trigger.current()).toMatchObject({ trigger: "@", query: "tomorrow" });
    type(e, " ");
    expect(marked(e, "due")).toHaveLength(1);
    expect(e.trigger.current()).toBeNull();
    enter(e);
    type(e, "Next");
    expect(items(e)).toEqual(["Essay @tomorrow ", "Next"]);
  });

  it("EC-DUE-10 Arabic @بكرة and a space close it too", () => {
    const e = mk([build.tasks([false]), build.p()], {}, "ar");
    caretTo(e, 3);
    type(e, "مقال @بكرة");
    expect(e.trigger.current()?.query).toBe("بكرة");
    type(e, " ");
    expect(e.trigger.current()).toBeNull();
    enter(e);
    expect(items(e)).toEqual(["مقال @بكرة ", ""]);
  });

  it("EC-DUE-10 a search with spaces that is not a date yet keeps the trigger; Escape closes it at any time", () => {
    const e = mk([build.tasks([false]), build.p()]);
    caretTo(e, 3);
    type(e, "Essay @next ");
    expect(e.trigger.current()).toMatchObject({ trigger: "@", query: "next " });
    type(e, "fri");
    expect(marked(e, "due")).toEqual([]); // the caret is still on the words
    expect(e.trigger.current()).toMatchObject({ query: "next fri" });
    type(e, " ");
    expect(marked(e, "due")).toEqual([
      { text: "@next fri", attrs: { date: "2026-12-11", raw: "next fri" } },
    ]);
    expect(e.trigger.current()).toBeNull();
    type(e, "and @someday ");
    expect(e.trigger.current()).toMatchObject({ query: "someday " });
    e.trigger.close();
    expect(e.trigger.current()).toBeNull();
  });

  it("EC-DUE-10 a paragraph's @word (no chip there) keeps the trigger as before", () => {
    const e = mk([build.p(T("x"))]);
    caretAfter(e, "x");
    type(e, " @tomorrow ");
    expect(marked(e, "due")).toEqual([]);
    expect(e.trigger.current()?.query).toBe("tomorrow ");
  });
});

describe("EC-DUE-11 · due and tag without the marks they keep apart from", () => {
  it("EC-DUE-11 due without tag, and tag without link, build an editor that marks its words", () => {
    const e = mk([build.tasks([false]), build.p()], { tag: false });
    caretTo(e, 3);
    type(e, "Essay @tomorrow ");
    expect(marked(e, "due")).toHaveLength(1);
    const f = mk([build.p(T("x"))], { link: false, noteLink: false });
    caretAfter(f, "x");
    type(f, " #exam ");
    expect(marked(f, "tag")).toEqual([{ text: "#exam", attrs: { name: "exam" } }]);
    // A chip is still one mark: the same words are never due twice.
    const due = e.tiptap.schema.marks["due"];
    expect(due?.excludes(due)).toBe(true);
  });
});

describe("EC-NLK-01 · note link chips", () => {
  it("EC-NLK-01 a chip carries the id and the title, an address when the host gives one, and plain text", () => {
    const e = mk([build.p(T("see "))], {
      noteLink: {
        href: ({ noteId, blockId }: { noteId: string; blockId: string | null }) =>
          `/n/${noteId}${blockId ? `#b=${blockId}` : ""}`,
      },
    });
    caretAfter(e, "see ");
    expect(e.commands.insertNoteLink({ noteId: "abc", title: "Cell biology", blockId: "b1" })).toBe(
      true,
    );
    const a = e.tiptap.view.dom.querySelector("a.muharrir-note-link");
    expect(a?.getAttribute("href")).toBe("/n/abc#b=b1");
    expect(a?.textContent).toBe("Cell biology");
    expect(e.getText()).toContain("see Cell biology");
    expect(e.getMarkdown().output).toContain("[[Cell biology]]");
    expect(e.commands.insertNoteLink({ noteId: "../x", title: "bad" })).toBe(false);
  });
});

describe("EC-NLK-07 · one space after a picked link", () => {
  it.each([
    ["see ", " more", "see Cell biology more"],
    ["see ", ", more", "see Cell biology, more"],
    ["see ", ".", "see Cell biology."],
    ["see ", "", "see Cell biology "],
    ["see ", "more", "see Cell biology more"],
  ])("EC-NLK-07 %j + chip + %j", (before, after, text) => {
    const e = mk([build.p(T(`${before}${after}`))]);
    caretAfter(e, before);
    expect(e.commands.insertNoteLink({ noteId: "abc", title: "Cell biology" })).toBe(true);
    expect(e.getText()).toBe(text);
  });
});

describe("EC-NLK-07 · closing punctuation takes the picked chip's space", () => {
  const typeAt = (e: MuharrirEditor, text: string): void => {
    const view = e.tiptap.view;
    const at = view.state.selection.from;
    const handled = view.someProp("handleTextInput", (f) =>
      f(view, at, at, text, () => view.state.tr),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(text));
  };
  it("EC-NLK-07 a comma right after the pick replaces the space; a letter keeps it", () => {
    const e = mk([build.p(T("see "))]);
    caretAfter(e, "see ");
    e.commands.insertNoteLink({ noteId: "abc", title: "Cell biology" });
    typeAt(e, ",");
    expect(e.getText()).toBe("see Cell biology,");
    const f = mk([build.p(T("see "))]);
    caretAfter(f, "see ");
    f.commands.insertNoteLink({ noteId: "abc", title: "Cell biology" });
    typeAt(f, "n");
    expect(f.getText()).toBe("see Cell biology n");
  });
});

describe("EC-NLK-02 · renames follow without an undo step", () => {
  it("EC-NLK-02 refreshNoteTitles rewrites stale titles only and stays out of history", () => {
    const link = (noteId: string, title: string): JSONObject => ({
      type: "noteLink",
      attrs: { noteId, blockId: null, title },
    });
    const e = mk([build.p(T("a "), link("n1", "Old"), T(" b "), link("n2", "Same"))]);
    expect(e.commands.refreshNoteTitles({ n1: "New", n2: "Same" })).toBe(true);
    const titles = [...e.tiptap.view.dom.querySelectorAll(".muharrir-note-link")].map(
      (x) => x.textContent,
    );
    expect(titles).toEqual(["New", "Same"]);
    expect(e.commands.refreshNoteTitles({ n1: "New" })).toBe(false);
    e.commands.undo();
    expect(e.tiptap.view.dom.querySelector(".muharrir-note-link")?.textContent).toBe("New");
  });
});

describe("EC-NLK-03 · opening a link", () => {
  it("EC-NLK-03 a click opens, Ctrl/Cmd-click opens in a new tab, Enter opens a selected chip", () => {
    const go = vi.fn();
    const e = mk(
      [
        build.p(T("x "), {
          type: "noteLink",
          attrs: { noteId: "n1", blockId: "b9", title: "Notes" },
        }),
      ],
      {
        noteLink: { open: go },
      },
    );
    const chip = e.tiptap.view.dom.querySelector(".muharrir-note-link");
    chip?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(go).toHaveBeenLastCalledWith({ noteId: "n1", blockId: "b9", newTab: false });
    chip?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }),
    );
    expect(go).toHaveBeenLastCalledWith({ noteId: "n1", blockId: "b9", newTab: true });
    e.tiptap.commands.setNodeSelection(3);
    e.tiptap.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(go).toHaveBeenCalledTimes(3);
  });
});

describe("EC-NLK-04 · stored links are cleaned on load", () => {
  it("EC-NLK-04 a bad id or block id is dropped, a long title cut", () => {
    const e = mk([
      build.p({
        type: "noteLink",
        attrs: { noteId: "<x>", blockId: "a b", title: "t".repeat(400) },
      }),
    ]);
    const json = JSON.stringify(e.getJSON());
    expect(json).toContain('"noteId":""');
    expect(json).not.toContain("a b");
    expect(json).not.toContain("t".repeat(301));
  });
});

describe("EC-NLK-05 · the [[ picker trigger", () => {
  it("EC-NLK-05 typing [[ and Mod-Alt-L open the trigger the picker reads", () => {
    const e = mk([build.p()]);
    type(e, "see [[cell");
    expect(e.trigger.current()).toMatchObject({ trigger: "[", query: "[cell" });
    const f = mk([build.p(T("word"))]);
    caretAfter(f, "word");
    expect(f.commands.startNoteLink()).toBe(true);
    expect(f.trigger.current()).toMatchObject({ trigger: "[", query: "[" });
    expect(f.getText()).toBe("word [[");
  });
});

describe("EC-BLK-01 · copy link to block", () => {
  it("EC-BLK-01 hands the caret's block address to the host, or refuses without one", () => {
    const copy = vi.fn();
    const e = mk([build.p(T("one")), build.p(T("two"))], {
      noteLink: { blockHref: (id: string) => `/n/me#b=${id}`, copy },
    });
    const [, second] = blockIds(e);
    caretAfter(e, "two");
    expect(e.commands.copyBlockLink()).toBe(true);
    expect(copy).toHaveBeenCalledWith(`/n/me#b=${second}`, { blockId: second });
    expect(e.commands.copyBlockLink("given")).toBe(true);
    expect(copy).toHaveBeenLastCalledWith("/n/me#b=given", { blockId: "given" });
    const f = mk([build.p(T("x"))]);
    expect(f.commands.copyBlockLink()).toBe(false);
  });
});
