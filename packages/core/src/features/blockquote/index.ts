import {
  KernelNodeBuilder,
  mergeAttributes,
  runCommand,
  wrappingInputRule,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";
import { parseCalloutAlert } from "../callout/alert.ts";

/** Blockquote attributes (`docs/internals/schema.md §4.1`). */
export interface BlockquoteAttrs extends BlockAttrs {
  readonly variant: "default" | "large" | "minimal" | null;
  /** Attribution (rendered as a trailing line in Markdown). */
  readonly cite: string | null;
}

// module-state-ok: immutable lookup, never mutated
const QUOTE_VARIANTS: readonly string[] = ["default", "large", "minimal"];

/** Block quotations (container of blocks). */
export const blockquote: FeatureDefinition<"blockquote"> = /* @__PURE__ */ defineFeature({
  id: "blockquote",
  group: "structure",
  requires: ["paragraph"],
  nodes: ["blockquote"],
  blockAttrs: {
    types: ["blockquote"],
    keys: ["id", "dir", "textAlign", "textColor", "backgroundColor", "indent", "lineHeight"],
  },
  agent: {
    description: "A block quotation containing blocks.",
    attrs: { variant: "default|large|minimal or null", cite: "attribution text or null" },
  },
  sanitize: {
    nodes: {
      blockquote: (a) => ({
        ...a,
        variant:
          typeof a["variant"] === "string" && QUOTE_VARIANTS.includes(a["variant"])
            ? a["variant"]
            : null,
        cite: typeof a["cite"] === "string" && a["cite"] !== "" ? a["cite"].slice(0, 500) : null,
      }),
    },
  },
  fidelity: [
    {
      format: "markdown",
      drops: [
        "variant",
        "dir",
        "textAlign",
        "textColor",
        "backgroundColor",
        "indent",
        "lineHeight",
      ],
    },
  ],
  keymap: {
    toggleBlockquote: {
      keys: ["Mod-Shift-b"],
      description: "Toggle quote",
      command: "toggleBlockquote",
    },
  },
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "blockquote",
      group: "block",
      content: "block+",
      defining: true,
      addAttributes() {
        const data = (name: string) => ({
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`),
          renderHTML: (a: Record<string, unknown>) =>
            typeof a[name] === "string" ? { [`data-${name}`]: a[name] } : {},
        });
        return { variant: data("variant"), cite: data("cite") };
      },
      parseHTML: () => [{ tag: "blockquote" }],
      renderHTML: ({ HTMLAttributes }) => ["blockquote", mergeAttributes(HTMLAttributes), 0],
      markdownTokenName: "blockquote",
      parseMarkdown: (token, helpers) => {
        if (ctx.enabled.has("callout")) {
          const alert = parseCalloutAlert(token, helpers);
          if (alert) return alert;
        }
        const parse = helpers.parseBlockChildren ?? helpers.parseChildren;
        return helpers.createNode("blockquote", undefined, parse(token.tokens ?? []));
      },
      renderMarkdown: (node, h) => {
        if (!node.content) return "";
        const out: string[] = [];
        node.content.forEach((child, index) => {
          const rendered = h.renderChild?.(child, index) ?? h.renderChildren([child]);
          out.push(
            rendered
              .split("\n")
              .map((line) => (line.trim() === "" ? ">" : `> ${line}`))
              .join("\n"),
          );
        });
        return out.join("\n>\n");
      },
      addCommands() {
        return {
          setBlockquote:
            () =>
            ({ commands }) =>
              commands.wrapIn(this.name),
          toggleBlockquote:
            () =>
            ({ commands }) =>
              commands.toggleWrap(this.name),
          unsetBlockquote:
            () =>
            ({ commands }) =>
              commands.lift(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { "Mod-Shift-b": () => runCommand(this.editor, "toggleBlockquote") };
      },
      addInputRules() {
        return [wrappingInputRule({ find: /^\s*>\s$/, type: this.type })];
      },
    }),
  ],
});
