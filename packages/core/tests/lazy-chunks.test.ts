// @vitest-environment jsdom
// The setup file warms the lazy chunks for every other file; this one tests the waiting path, so it keeps them cold.
Reflect.set(globalThis, "muharrirColdChunks", true);

import { afterEach, describe, expect, it, vi } from "vitest";
import { dueScan } from "../src/features/due/index.ts";
import { embedViewChunk } from "../src/features/embed/index.ts";
import { emojiData } from "../src/features/inline/index.ts";
import { audioPlayerChunk, mediaFailureChunk } from "../src/features/media/view.ts";
import { tagScan } from "../src/features/tag/index.ts";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";
import { TextSelection } from "../src/kernel/index.ts";
import { htmlCleaner, loadHtmlCleaner } from "../src/paste/clean/load.ts";

const NOW = new Date(2026, 11, 5, 9, 0);
const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[]): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    features: { tag: true, due: { now: () => NOW } } as never, // as-ok: optional features off the preset
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const type = (e: MuharrirEditor, text: string): void => {
  for (const ch of text) e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(ch));
};
const marked = (e: MuharrirEditor, name: string): string[] => {
  const out: string[] = [];
  e.tiptap.state.doc.descendants((node) => {
    if (node.isText && node.marks.some((m) => m.type.name === name)) out.push(node.text ?? "");
  });
  return out;
};
/** Let a resolved chunk's `then` and the dispatch it makes run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

describe("EC-PST-22 · an HTML paste that beats the lazy cleaner chunk", () => {
  it("EC-PST-22 waits for the cleaner, then lands cleaned at the caret, once", async () => {
    expect(htmlCleaner()).toBeNull();
    const e = mk([build.p(build.text("seed"))]);
    const before = e.getText();
    const outcome = e.clipboard.paste({
      html: '<p><span style="font-weight:700">bold</span> <script>alert(1)</script>word</p>',
      text: "bold word",
    });
    expect(outcome.handledBy).toBe("deferred");
    expect(e.getText()).toBe(before);
    await loadHtmlCleaner();
    await settle();
    expect(e.getText().match(/bold word/g)?.length).toBe(1);
    expect(e.getHTML()).not.toContain("script");
  });
});

describe("EC-TAG-06 · tags typed before the tag scanner chunk is here", () => {
  it("EC-TAG-06 nothing is fetched without a #, then the edits made while it loads are marked", async () => {
    const e = mk([build.p()]);
    type(e, "plain words ");
    expect(tagScan.peek()).toBeNull();
    type(e, "study #bio now");
    expect(marked(e, "tag")).toEqual([]);
    await tagScan.load();
    await settle();
    expect(marked(e, "tag")).toEqual(["#bio"]);
    type(e, " and #chem ");
    expect(marked(e, "tag")).toEqual(["#bio", "#chem"]);
  });

  it("EC-DUE-05 a @date typed in a task while the due chunk loads is marked when it comes", async () => {
    const e = mk([build.tasks([false]), build.p()]);
    const { state, view } = e.tiptap;
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, 3)));
    type(e, "Essay @tomorrow ");
    expect(marked(e, "due")).toEqual([]);
    await dueScan.load();
    await settle();
    expect(marked(e, "due")).toEqual(["@tomorrow"]);
  });
});

describe("EC-INP-26 · emoji before the catalog chunk is here", () => {
  it("EC-INP-26 insertEmoji waits for the catalog, then inserts once", async () => {
    const e = mk([build.p()]);
    expect(emojiData.peek()).toBeNull();
    expect(e.commands.insertEmoji("smile")).toBe(true);
    expect(JSON.stringify(e.getJSON())).not.toContain('"type":"emoji"');
    await emojiData.load();
    await settle();
    expect(JSON.stringify(e.getJSON()).match(/"type":"emoji"/g)?.length).toBe(1);
    expect(e.commands.insertEmoji("not_an_emoji_name")).toBe(false);
  });
});

describe("EC-EMB-16 · an embed drawn before the embed view chunk is here", () => {
  it("EC-EMB-16 the plain figure stands in, its frame waits, the view takes it over in place", async () => {
    expect(embedViewChunk.peek()).toBeNull();
    const e = mk([
      { type: "embed", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } },
    ]);
    const figure = e.tiptap.view.dom.querySelector<HTMLElement>("figure.muharrir-embed");
    const frame = figure?.querySelector("iframe");
    expect(figure).not.toBeNull();
    expect(frame?.hasAttribute("src")).toBe(false);
    await embedViewChunk.load();
    await settle();
    expect(e.tiptap.view.dom.querySelector("figure.muharrir-embed")).toBe(figure);
    expect(frame?.getAttribute("src")).toContain("youtube");
    expect(figure?.dataset["embedState"]).toBe("loading");
    expect(figure?.querySelector(".muharrir-embed__cover")).not.toBeNull();
  });
});

describe("EC-MED-34 · an audio block drawn before the player chunk is here", () => {
  it("EC-MED-34 an empty player row holds its place, then the player fills it", async () => {
    expect(audioPlayerChunk.peek()).toBeNull();
    const e = mk([{ type: "audio", attrs: { src: "https://example.com/a.mp3", title: "Song" } }]);
    const audio = e.tiptap.view.dom.querySelector("audio");
    const shell = e.tiptap.view.dom.querySelector(".muharrir-player");
    expect(audio?.hasAttribute("controls")).toBe(false);
    expect(shell?.childElementCount).toBe(0);
    await audioPlayerChunk.load();
    await settle();
    const player = e.tiptap.view.dom.querySelector(".muharrir-player");
    expect(player?.querySelector(".muharrir-player__toggle")).not.toBeNull();
    expect(e.tiptap.view.dom.querySelectorAll(".muharrir-player")).toHaveLength(1);
  });
});

describe("EC-MED-35 · media that fails before the error box's chunk is here", () => {
  it("EC-MED-35 the box is drawn when the chunk arrives, and not at all once the media loads again", async () => {
    expect(mediaFailureChunk.peek()).toBeNull();
    vi.useFakeTimers();
    try {
      const e = mk([
        { type: "image", attrs: { src: "https://cdn.test/a.png", alt: "a" } },
        { type: "image", attrs: { src: "https://cdn.test/b.png", alt: "b" } },
      ]);
      const [a, b] = [...e.tiptap.view.dom.querySelectorAll<HTMLElement>("figure.muharrir-image")];
      const fire = (f: HTMLElement | undefined, type: "error" | "load"): void => {
        f?.querySelector("img")?.dispatchEvent(new Event(type));
      };
      // Five retries with backoff, then the sixth failure is final (EC-MED-18).
      for (const delay of [250, 500, 1000, 2000, 4000]) {
        fire(a, "error");
        fire(b, "error");
        await vi.advanceTimersByTimeAsync(delay);
      }
      fire(a, "error");
      fire(b, "error");
      expect(a?.dataset["loadState"]).toBe("error");
      expect(a?.querySelector(".muharrir-media__error")).toBeNull(); // its chunk is on its way
      fire(b, "load"); // b recovers before the chunk is here: it never gets a box
      await mediaFailureChunk.load();
      await vi.advanceTimersByTimeAsync(0);
      expect(a?.querySelector(".muharrir-media__error")).not.toBeNull();
      expect(b?.querySelector(".muharrir-media__error")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
