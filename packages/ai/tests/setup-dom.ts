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
if (typeof document !== "undefined") document.hasFocus = (): boolean => true; // jsdom: the page counts as focused
