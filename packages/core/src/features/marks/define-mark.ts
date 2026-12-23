import type { ParseRule } from "../../kernel/index.ts";
import {
  type JSONContent,
  type KernelExtension,
  KernelMarkBuilder,
  type MarkdownParseHelpers,
  type MarkdownRendererHelpers,
  type MarkdownToken,
  markInputRule,
  mergeAttributes,
  runCommand,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Declarative description of a simple (attribute-free) mark. */
export interface SimpleMarkSpec<Id extends string> {
  readonly id: Id;
  readonly description: string;
  readonly parse: readonly ParseRule[];
  readonly tag: string;
  /** Capitalized command suffix, e.g. `Bold` → `toggleBold`. */
  readonly command: string;
  readonly shortcuts: readonly string[];
  readonly inputRegexes?: readonly RegExp[];
  /** Markdown token name + delimiter; omit for marks Markdown cannot express (loss is reported). */
  readonly markdown?: { readonly token: string; readonly delimiter: string };
  readonly excludes?: string;
  readonly spanning?: boolean;
}

function markdownHandlers<Id extends string>(
  spec: SimpleMarkSpec<Id>,
): {
  markdownTokenName?: string;
  parseMarkdown?: (
    token: MarkdownToken,
    helpers: MarkdownParseHelpers,
  ) => ReturnType<MarkdownParseHelpers["applyMark"]>;
  renderMarkdown: (node: JSONContent, h: MarkdownRendererHelpers) => string;
} {
  const md = spec.markdown;
  if (!md) return { renderMarkdown: (node, h) => h.renderChildren(node) };
  return {
    markdownTokenName: md.token,
    parseMarkdown: (token, helpers) =>
      helpers.applyMark(spec.id, helpers.parseInline(token.tokens ?? [])),
    renderMarkdown: (node, h) => `${md.delimiter}${h.renderChildren(node)}${md.delimiter}`,
  };
}

/** Build a feature for a simple mark (bold, italic, …). */
export function defineSimpleMark<const Id extends string>(
  spec: SimpleMarkSpec<Id>,
): FeatureDefinition<Id> {
  return defineFeature({
    id: spec.id,
    group: "mark",
    marks: [spec.id],
    agent: { description: spec.description },
    keymap: {
      [`toggle${spec.command}`]: {
        keys: spec.shortcuts,
        description: spec.description,
        command: `toggle${spec.command}`,
      },
    },
    ...(spec.markdown ? {} : { fidelity: [{ format: "markdown" as const, drops: ["*"] }] }),
    extensions: (): readonly KernelExtension[] => [
      KernelMarkBuilder.create({
        name: spec.id,
        ...(spec.excludes !== undefined ? { excludes: spec.excludes } : {}),
        ...(spec.spanning === false ? { spanning: false } : {}),
        parseHTML: () => [...spec.parse],
        renderHTML: ({ HTMLAttributes }) => [spec.tag, mergeAttributes(HTMLAttributes), 0],
        ...markdownHandlers(spec),
        addCommands() {
          return {
            [`set${spec.command}`]:
              () =>
              ({ commands }) =>
                commands.setMark(this.name),
            [`toggle${spec.command}`]:
              () =>
              ({ commands }) =>
                commands.toggleMark(this.name),
            [`unset${spec.command}`]:
              () =>
              ({ commands }) =>
                commands.unsetMark(this.name),
          };
        },
        addKeyboardShortcuts() {
          const out: Record<string, () => boolean> = {};
          for (const key of spec.shortcuts)
            out[key] = () => runCommand(this.editor, `toggle${spec.command}`);
          return out;
        },
        addInputRules() {
          return (spec.inputRegexes ?? []).map((find) => markInputRule({ find, type: this.type }));
        },
      }),
    ],
  });
}
