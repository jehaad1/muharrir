import { CODE_EDGE_SPACE } from "../../io/markdown-code.ts";
import {
  KernelMarkBuilder,
  markInputRule,
  mergeAttributes,
  runCommand,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { sanitizeColor } from "../../schema/attrs.ts";

function shortestUnusedBacktickRun(text: string): number {
  const used = new Set<number>();
  for (const m of text.matchAll(/`+/g)) used.add(m[0].length);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** Inline code (excludes every other mark). */
export const code: FeatureDefinition<"code"> = /* @__PURE__ */ defineFeature({
  id: "code",
  group: "mark",
  marks: ["code"],
  agent: { description: "Inline code." },
  keymap: { toggleCode: { keys: ["Mod-e"], description: "Inline code", command: "toggleCode" } },
  extensions: () => [
    KernelMarkBuilder.create({
      name: "code",
      excludes: "_",
      code: true,
      exitable: true,
      inclusive: false,
      parseHTML: () => [{ tag: "code" }],
      renderHTML: ({ HTMLAttributes }) => ["code", mergeAttributes(HTMLAttributes), 0],
      markdownTokenName: "codespan",
      parseMarkdown: (token, helpers) =>
        helpers.applyMark("code", [{ type: "text", text: token.text ?? "" }]),
      renderMarkdown: (node, h, ctx) => {
        if (!node.content) return "";
        const markText = typeof ctx?.meta?.["markText"] === "string" ? ctx.meta["markText"] : "";
        const fence = "`".repeat(shortestUnusedBacktickRun(markText));
        // The renderer calls this to learn the delimiters (it substitutes the content), so decide from the span's text.
        // Edge spaces arrive as CODE_EDGE_SPACE (`io/markdown-code.ts`); CommonMark strips ONE space from each side when
        // both sides have one (and the text is not only spaces), so text that starts or ends with a space or a
        // backtick is padded to read back exactly.
        const blank = markText.replaceAll(CODE_EDGE_SPACE, " ");
        const spaced = /^ | $/.test(blank) && blank.trim() !== "";
        const pad = spaced || markText.startsWith("`") || markText.endsWith("`") ? " " : "";
        return `${fence}${pad}${h.renderChildren(node.content)}${pad}${fence}`;
      },
      addCommands() {
        return {
          setCode:
            () =>
            ({ commands }) =>
              commands.setMark(this.name),
          toggleCode:
            () =>
            ({ commands }) =>
              commands.toggleMark(this.name),
          unsetCode:
            () =>
            ({ commands }) =>
              commands.unsetMark(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { "Mod-e": () => runCommand(this.editor, "toggleCode") };
      },
      addInputRules() {
        return [
          markInputRule({ find: /(?:^|\s)(`(?!\s+`)((?:[^`]+))`(?!\s+`))$/, type: this.type }),
        ];
      },
    }),
  ],
});

/** Highlight attributes. */
export interface HighlightAttrs {
  readonly color: string | null;
}

/** Text highlight with an optional color token/hex. */
export const highlight: FeatureDefinition<"highlight"> = /* @__PURE__ */ defineFeature({
  id: "highlight",
  group: "mark",
  marks: ["highlight"],
  agent: { description: "Highlighted text.", attrs: { color: "color token or hex" } },
  keymap: {
    toggleHighlight: {
      keys: ["Mod-Shift-h"],
      description: "Highlight",
      command: "toggleHighlight",
    },
  },
  fidelity: [{ format: "markdown", drops: ["*"] }],
  sanitize: {
    marks: { highlight: (a) => ({ color: sanitizeColor(a["color"]) }) },
  },
  extensions: () => [
    KernelMarkBuilder.create({
      name: "highlight",
      addAttributes() {
        return {
          color: {
            default: null,
            parseHTML: (el: HTMLElement) => sanitizeColor(el.getAttribute("data-color")),
            renderHTML: (attrs: Record<string, unknown>) => {
              const c = attrs["color"];
              if (typeof c !== "string") return {};
              return c.startsWith("#")
                ? { "data-color": c, style: `background-color:${c}` }
                : { "data-color": c };
            },
          },
        };
      },
      parseHTML: () => [{ tag: "mark" }],
      renderHTML: ({ HTMLAttributes }) => ["mark", mergeAttributes(HTMLAttributes), 0],
      renderMarkdown: (node, h) => h.renderChildren(node),
      addCommands() {
        return {
          setHighlight:
            (attrs?: { color?: string | null }) =>
            ({ commands }) =>
              commands.setMark(this.name, attrs),
          toggleHighlight:
            (attrs?: { color?: string | null }) =>
            ({ commands }) =>
              commands.toggleMark(this.name, attrs),
          unsetHighlight:
            () =>
            ({ commands }) =>
              commands.unsetMark(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { "Mod-Shift-h": () => runCommand(this.editor, "toggleHighlight") };
      },
      addInputRules() {
        return [
          markInputRule({ find: /(?:^|\s)(==(?!\s+==)((?:[^=]+))==(?!\s+==))$/, type: this.type }),
        ];
      },
    }),
  ],
});
