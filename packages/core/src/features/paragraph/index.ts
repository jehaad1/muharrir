import { KernelNodeBuilder, mergeAttributes, runCommand } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";
import { isTocMarker } from "../toc/marker.ts";

const NBSP = " ";
const EMPTY_PARAGRAPH_MARKDOWN = "&nbsp;";

/** Paragraph attributes (`docs/internals/schema.md §4.1`). */
export type ParagraphAttrs = BlockAttrs;

/** The default text block. */
export const paragraph: FeatureDefinition<"paragraph"> = /* @__PURE__ */ defineFeature({
  id: "paragraph",
  group: "text",
  nodes: ["paragraph"],
  blockAttrs: {
    types: ["paragraph"],
    keys: ["id", "dir", "textAlign", "textColor", "backgroundColor", "indent", "lineHeight"],
  },
  agent: { description: "A paragraph of text.", attrs: { textAlign: "start|center|end|justify" } },
  keymap: {
    setParagraph: {
      keys: ["Mod-Alt-0"],
      description: "Convert to paragraph",
      command: "setParagraph",
    },
  },
  fidelity: [
    {
      format: "markdown",
      drops: ["dir", "textAlign", "textColor", "backgroundColor", "indent", "lineHeight"],
    },
  ],
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "paragraph",
      priority: 1000,
      group: "block",
      content: "inline*",
      parseHTML: () => [{ tag: "p" }],
      renderHTML: ({ HTMLAttributes }) => ["p", mergeAttributes(HTMLAttributes), 0],
      markdownTokenName: "paragraph",
      parseMarkdown: (token, helpers) => {
        if (ctx.enabled.has("toc") && isTocMarker(token.text ?? ""))
          return helpers.createNode("toc");
        const tokens = token.tokens ?? [];
        if (tokens.length === 1 && tokens[0]?.type === "image")
          return helpers.parseChildren([tokens[0]]);
        const content = helpers.parseInline(tokens);
        const first = tokens[0];
        const marker =
          tokens.length === 1 &&
          first?.type === "text" &&
          (first.raw === EMPTY_PARAGRAPH_MARKDOWN ||
            first.text === EMPTY_PARAGRAPH_MARKDOWN ||
            first.raw === NBSP);
        if (marker) return helpers.createNode("paragraph", undefined, []);
        return helpers.createNode("paragraph", undefined, content);
      },
      renderMarkdown: (node, h, ctx) => {
        const content = Array.isArray(node.content) ? node.content : [];
        if (content.length === 0) {
          const prev = ctx?.previousNode;
          const prevEmpty =
            prev?.type === "paragraph" &&
            (!Array.isArray(prev.content) || prev.content.length === 0);
          return prevEmpty ? EMPTY_PARAGRAPH_MARKDOWN : "";
        }
        return h.renderChildren(content);
      },
      addCommands() {
        return {
          setParagraph:
            () =>
            ({ commands }) =>
              commands.setNode(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { "Mod-Alt-0": () => runCommand(this.editor, "setParagraph") };
      },
    }),
  ],
});
