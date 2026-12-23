import {
  KernelNodeBuilder,
  mergeAttributes,
  runCommand,
  textblockTypeInputRule,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";

/** Heading level. */
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
/** Heading options. */
export interface HeadingOptions {
  /** Levels people can pick, 1 to 6. */
  readonly levels: readonly HeadingLevel[];
}
/** Heading attributes. */
export interface HeadingAttrs extends BlockAttrs {
  readonly level: HeadingLevel;
}

/** Headings 1–6. */
export const heading: FeatureDefinition<"heading", HeadingOptions> = /* @__PURE__ */ defineFeature({
  id: "heading",
  group: "text",
  requires: ["paragraph"],
  nodes: ["heading"],
  options: { levels: [1, 2, 3, 4, 5, 6] },
  blockAttrs: {
    types: ["heading"],
    keys: ["id", "dir", "textAlign", "textColor", "backgroundColor", "indent", "lineHeight"],
  },
  agent: { description: "A heading.", attrs: { level: "1–6" } },
  keymap: {
    toggleHeading: {
      keys: ["Mod-Alt-1", "Mod-Alt-2", "Mod-Alt-3", "Mod-Alt-4", "Mod-Alt-5", "Mod-Alt-6"],
      description: "Toggle heading level",
      command: "toggleHeading",
    },
  },
  sanitize: {
    nodes: {
      heading: (a) => ({
        ...a,
        level: Math.min(6, Math.max(1, Math.trunc(Number(a["level"]) || 1))),
      }),
    },
  },
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "heading",
      group: "block",
      content: "inline*",
      defining: true,
      addAttributes() {
        return {
          level: {
            default: 1,
            rendered: false,
            parseHTML: (el: HTMLElement) => {
              const n = Number(/^h([1-6])$/i.exec(el.tagName)?.[1] ?? 1);
              return (ctx.options.levels as readonly number[]).includes(n)
                ? n
                : (ctx.options.levels[0] ?? 1);
            },
          },
        };
      },
      parseHTML: () => ctx.options.levels.map((level) => ({ tag: `h${level}` })),
      renderHTML: ({ node, HTMLAttributes }) => {
        const raw = Number(node.attrs["level"]);
        const level = (ctx.options.levels as readonly number[]).includes(raw)
          ? raw
          : (ctx.options.levels[0] ?? 1);
        const id = node.attrs["id"];
        return [
          `h${level}`,
          mergeAttributes(HTMLAttributes, typeof id === "string" ? { id } : {}),
          0,
        ];
      },
      markdownTokenName: "heading",
      parseMarkdown: (token, helpers) =>
        helpers.createNode(
          "heading",
          { level: token.depth || 1 },
          helpers.parseInline(token.tokens ?? []),
        ),
      renderMarkdown: (node, h) => {
        const level = Number(node.attrs?.["level"] ?? 1);
        if (!node.content) return "";
        return `${"#".repeat(level)} ${h.renderChildren(node.content)}`;
      },
      addCommands() {
        return {
          setHeading:
            (attrs: { level: HeadingLevel }) =>
            ({ commands }) =>
              (ctx.options.levels as readonly number[]).includes(attrs.level) &&
              commands.setNode(this.name, attrs),
          toggleHeading:
            (attrs: { level: HeadingLevel }) =>
            ({ commands }) =>
              (ctx.options.levels as readonly number[]).includes(attrs.level) &&
              commands.toggleNode(this.name, "paragraph", attrs),
        };
      },
      addKeyboardShortcuts() {
        const out: Record<string, () => boolean> = {};
        for (const level of ctx.options.levels) {
          out[`Mod-Alt-${level}`] = () => runCommand(this.editor, "toggleHeading", { level });
        }
        return out;
      },
      addInputRules() {
        return ctx.options.levels.map((level) =>
          textblockTypeInputRule({
            find: new RegExp(`^(#{${level}})\\s$`),
            type: this.type,
            getAttributes: { level },
          }),
        );
      },
    }),
  ],
});
