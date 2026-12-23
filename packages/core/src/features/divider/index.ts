import { KernelNodeBuilder, mergeAttributes, nodeInputRule } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Divider attributes. */
export interface DividerAttrs {
  readonly id: string | null;
}

/** Horizontal rule (`---`). */
export const divider: FeatureDefinition<"divider"> = /* @__PURE__ */ defineFeature({
  id: "divider",
  group: "structure",
  nodes: ["divider"],
  blockAttrs: { types: ["divider"], keys: ["id"] },
  agent: { description: "A horizontal divider." },
  extensions: () => [
    KernelNodeBuilder.create({
      name: "divider",
      group: "block",
      atom: true,
      selectable: true,
      parseHTML: () => [{ tag: "hr" }],
      renderHTML: ({ HTMLAttributes }) => ["hr", mergeAttributes(HTMLAttributes)],
      markdownTokenName: "hr",
      parseMarkdown: (_token, helpers) => helpers.createNode("divider"),
      renderMarkdown: () => "---",
      addCommands() {
        return {
          setDivider:
            () =>
            ({ commands }) =>
              commands.insertContent({ type: this.name }),
        };
      },
      addInputRules() {
        return [nodeInputRule({ find: /^(?:---|—-|___\s|\*\*\*\s)$/, type: this.type })];
      },
    }),
  ],
});
