import { beforeAll } from "vitest";

// jsdom has no layout engine: ProseMirror measures through these when scrolling the selection into view.
const empty = (): DOMRect =>
  ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
  }) as DOMRect;
const none = (): DOMRectList =>
  ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {
      /* no rects */
    },
  }) as unknown as DOMRectList;
if (typeof Range !== "undefined") {
  Range.prototype.getBoundingClientRect ??= empty;
  Range.prototype.getClientRects ??= none;
}
if (typeof Element !== "undefined") {
  Element.prototype.getClientRects ??= none;
  Element.prototype.scrollIntoView ??= () => undefined;
}

// The HTML paste cleaner, the #tag / @due scanners, the emoji catalog, the embed view and the audio player are lazy chunks in the browser; tests paste and type
// synchronously, so load them first. A file that tests the waiting path sets `muharrirColdChunks` at its top level
// (collection runs before this hook).
beforeAll(async () => {
  if (Reflect.get(globalThis, "muharrirColdChunks") === true) return;
  const [cleaner, tag, due, inline, embed, media] = await Promise.all([
    import("../src/paste/clean/load.ts"),
    import("../src/features/tag/index.ts"),
    import("../src/features/due/index.ts"),
    import("../src/features/inline/index.ts"),
    import("../src/features/embed/index.ts"),
    import("../src/features/media/view.ts"),
  ]);
  await Promise.all([
    cleaner.loadHtmlCleaner(),
    tag.tagScan.load(),
    due.dueScan.load(),
    inline.emojiData.load(),
    embed.embedViewChunk.load(),
    media.audioPlayerChunk.load(),
    media.mediaFailureChunk.load(),
  ]);
});
