import {
  createBlockMarkdownSpec,
  Fragment,
  KernelNodeBuilder,
  mergeAttributes,
  type ProseNode,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";

/** Columns attributes (`docs/internals/schema.md §4.6`). */
export interface ColumnsAttrs extends Pick<BlockAttrs, "id"> {
  readonly gap: "sm" | "md" | "lg" | null;
}
/** Column attributes. */
export interface ColumnAttrs {
  /** Relative weight (flex-grow); sums are normalized. `null` = 1. */
  readonly width: number | null;
}

const columnsSpec = createBlockMarkdownSpec({ nodeName: "columns", allowedAttributes: ["gap"] });
const columnSpec = createBlockMarkdownSpec({ nodeName: "column", allowedAttributes: ["width"] });

/** 2–5 side-by-side columns of blocks. */
export const columns: FeatureDefinition<"columns"> = /* @__PURE__ */ defineFeature({
  id: "columns",
  group: "structure",
  requires: ["paragraph"],
  nodes: ["columns", "column"],
  blockAttrs: { types: ["columns"], keys: ["id"] },
  agent: {
    description: "2–5 side-by-side columns; each column holds blocks.",
    attrs: { gap: "sm|md|lg or null", width: "relative weight on a column (default 1)" },
  },
  sanitize: {
    nodes: {
      columns: (a) => ({
        ...a,
        gap: a["gap"] === "sm" || a["gap"] === "md" || a["gap"] === "lg" ? a["gap"] : null,
      }),
      column: (a) => {
        const w = Number(a["width"]);
        return { ...a, width: Number.isFinite(w) && w > 0 ? Math.min(w, 100) : null };
      },
    },
  },
  extensions: () => [
    KernelNodeBuilder.create({
      name: "columns",
      group: "block",
      content: "column{2,5}",
      isolating: true,
      addCommands() {
        return {
          /**
           * Delete the column that holds the caret. A `columns` block can never keep a single column: the last two
           * collapse into plain blocks (EC-CON-13).
           */
          removeLayoutColumn:
            () =>
            ({ state, tr, dispatch }) => {
              const { $from } = state.selection;
              for (let d = $from.depth; d > 0; d--) {
                if ($from.node(d).type.name !== "column") continue;
                const columnsPos = $from.before(d - 1);
                const columnsNode = $from.node(d - 1);
                const index = $from.index(d - 1);
                const rest: ProseNode[] = [];
                columnsNode.forEach((child, _o, i) => {
                  if (i !== index) rest.push(child);
                });
                const replacement =
                  rest.length >= 2
                    ? Fragment.from(columnsNode.copy(Fragment.from(rest)))
                    : (rest[0]?.content ??
                      Fragment.from(state.schema.nodes["paragraph"]?.create()));
                if (dispatch) {
                  tr.replaceWith(columnsPos, columnsPos + columnsNode.nodeSize, replacement);
                  dispatch(tr.scrollIntoView());
                }
                return true;
              }
              return false;
            },
        };
      },
      addAttributes() {
        return {
          gap: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-gap"),
            renderHTML: (a: Record<string, unknown>) =>
              a["gap"] ? { "data-gap": String(a["gap"]) } : {},
          },
        };
      },
      parseHTML: () => [{ tag: "div.muharrir-columns" }],
      renderHTML: ({ HTMLAttributes }) => [
        "div",
        mergeAttributes(HTMLAttributes, { class: "muharrir-columns" }),
        0,
      ],
      markdownTokenName: "columns",
      markdownTokenizer: columnsSpec.markdownTokenizer,
      parseMarkdown: columnsSpec.parseMarkdown,
      renderMarkdown: columnsSpec.renderMarkdown,
    }),
    KernelNodeBuilder.create({
      name: "column",
      content: "block+",
      isolating: true,
      selectable: false,
      addAttributes() {
        return {
          width: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-width"),
            renderHTML: (a: Record<string, unknown>) =>
              a["width"]
                ? { "data-width": String(a["width"]), style: `flex-grow:${a["width"]}` }
                : {},
          },
        };
      },
      parseHTML: () => [{ tag: "div.muharrir-column" }],
      renderHTML: ({ HTMLAttributes }) => [
        "div",
        mergeAttributes(HTMLAttributes, { class: "muharrir-column" }),
        0,
      ],
      markdownTokenName: "column",
      markdownTokenizer: columnSpec.markdownTokenizer,
      parseMarkdown: columnSpec.parseMarkdown,
      renderMarkdown: columnSpec.renderMarkdown,
    }),
  ],
});
