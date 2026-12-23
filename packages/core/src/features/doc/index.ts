import { KernelNodeBuilder } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { sanitizeDir } from "../../schema/attrs.ts";
import { CURRENT_SCHEMA_VERSION } from "../../schema/constants.ts";

/** Attributes of the root `doc` node (`docs/internals/schema.md §2`). */
export interface DocAttrs {
  readonly schemaVersion: number;
  readonly dir: "auto" | "ltr" | "rtl";
  readonly lang: string | null;
}

/** Root document options. */
export interface DocOptions {
  /** Content expression of the root; `"paragraph"` makes a single-block (inline/chat-line) document. */
  readonly content: "block+" | "paragraph";
}

/** Root document, text leaf. Always enabled. */
export const doc: FeatureDefinition<"doc", DocOptions> = /* @__PURE__ */ defineFeature({
  id: "doc",
  group: "system",
  nodes: ["doc", "text"],
  options: { content: "block+" },
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "doc",
      topNode: true,
      content: ctx.options.content,
      renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, "\n\n") : ""),
      addAttributes() {
        return {
          schemaVersion: { default: CURRENT_SCHEMA_VERSION },
          dir: {
            default: "auto",
            parseHTML: (el: HTMLElement) => sanitizeDir(el.getAttribute("dir")) ?? "auto",
          },
          lang: { default: null },
        };
      },
    }),
    KernelNodeBuilder.create({
      name: "text",
      group: "inline",
      renderMarkdown: (node) => node.text ?? "",
    }),
  ],
});
