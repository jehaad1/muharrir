import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no layout: ProseMirror measures through these.
const rect = (): DOMRect =>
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
Range.prototype.getBoundingClientRect = rect;
Range.prototype.getClientRects = () =>
  ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {
      /* no rects */
    },
  }) as unknown as DOMRectList;
Element.prototype.scrollIntoView = () => undefined;
// jsdom has no CSS.escape; ids are plain alphanumerics here, so escaping the few selector-significant characters is enough.
if (typeof CSS === "undefined" || typeof CSS.escape !== "function")
  (globalThis as { CSS?: unknown }).CSS = {
    escape: (value: string): string =>
      value.replace(/[^a-zA-Z0-9_\u00a0-\uffff-]/g, (c) => `\\${c}`),
  };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Lazy UI gates load their chunk on first render. A test file that ends first would see the chunk arrive after the
// worker closed (a React act warning written to a dead RPC, which Vitest reports as an unhandled error): warm them.
await Promise.all([
  import("../src/commands/command-palette.tsx"),
  import("../src/commands/shortcuts-dialog.tsx"),
  import("../src/blocks/block-menu.tsx"),
  import("../src/blocks/slash-menu.tsx"),
  import("../src/blocks/block-handle.tsx"),
  import("../src/inline/inline-menu.tsx"),
  import("../src/ui/media-controls.tsx"),
  import("../src/ui/table-controls.tsx"),
  import("../src/ui/url-tools.tsx"),
  import("../src/find/find-bar.tsx"),
  import("../src/ui/mobile-toolbar.tsx"),
  import("../src/ui/text-style-menus.tsx"),
  import("../src/ui/bubble-toolbar.tsx"),
  import("../src/tables/table-grips.tsx"),
  import("../src/islands/islands.tsx"),
  import("../src/geometry/table-resize.ts"),
]);

afterEach(() => cleanup());
