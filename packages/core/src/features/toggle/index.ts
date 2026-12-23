import {
  createBlockMarkdownSpec,
  KernelExtensionBuilder,
  KernelNodeBuilder,
  type MarkdownToken,
  mergeAttributes,
  Selection,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";
import { type DomNodeView, plainView, type ToggleViewProps, toggleView } from "./node-view.ts";
import { isToggleOpen, setToggleOpen, toggleAround, toggleStatePlugin } from "./state.ts";

/** Toggle attributes (`docs/internals/schema.md §4.3`). */
export interface ToggleAttrs
  extends Pick<BlockAttrs, "id" | "dir" | "backgroundColor" | "textColor"> {
  /** Summary styled as heading n (`null`/`0` = normal text). */
  readonly level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | null;
  /** `null` = per-viewer state (default); `true`/`false` only when `toggle.persist`. */
  readonly open: boolean | null;
}
/** Toggle options. */
export interface ToggleOptions {
  /** Store the open state in the document (`open` attribute) instead of per viewer. */
  readonly persist: boolean;
}

/** Clean toggle attributes from untrusted input (Markdown attributes arrive as strings). */
export function sanitizeToggle(a: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const n = Math.trunc(Number(a["level"]));
  const open = a["open"];
  return {
    ...a,
    level: Number.isFinite(n) && n >= 1 && n <= 6 ? n : null,
    open:
      open === true || open === "true" ? true : open === false || open === "false" ? false : null,
  };
}

const spec = createBlockMarkdownSpec({ nodeName: "toggle", allowedAttributes: ["level", "open"] });
const SUMMARY = /^::summary[ \t]+(.*)(?:\n|$)/;

/** Collapsible block: an inline summary and a block body. */
export const toggle: FeatureDefinition<"toggle", ToggleOptions> = /* @__PURE__ */ defineFeature({
  id: "toggle",
  group: "structure",
  requires: ["paragraph"],
  nodes: ["toggle", "toggleSummary", "toggleContent"],
  options: { persist: false },
  blockAttrs: { types: ["toggle"], keys: ["id", "dir", "textColor", "backgroundColor"] },
  agent: {
    description: "A collapsible block: a one-line summary and a body of blocks.",
    attrs: {
      level: "summary heading level 1–6 or null",
      open: "true|false|null (null = per viewer)",
    },
  },
  sanitize: { nodes: { toggle: sanitizeToggle } },
  fidelity: [{ format: "markdown", drops: ["dir", "textColor", "backgroundColor"] }],
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "toggle",
      group: "block",
      content: "toggleSummary toggleContent",
      defining: true,
      isolating: true,
      addAttributes() {
        return {
          level: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-level"),
            renderHTML: (a: Record<string, unknown>) =>
              a["level"] ? { "data-level": String(a["level"]) } : {},
          },
          open: {
            default: null,
            parseHTML: (el: HTMLElement) =>
              ctx.options.persist && el.hasAttribute("open") ? true : null,
            renderHTML: (a: Record<string, unknown>) => (a["open"] === true ? { open: "" } : {}),
          },
        };
      },
      addNodeView() {
        // The editing DOM is a div with a chevron; `renderHTML` (`<details>`) is only the static / clipboard form.
        return ((props: ToggleViewProps): DomNodeView =>
          toggleView(props, (open) =>
            ctx.t.t(open ? "toggle.collapse" : "toggle.expand"),
          )) as never;
      },
      parseHTML: () => [{ tag: "details" }],
      renderHTML: ({ HTMLAttributes }) => [
        "details",
        mergeAttributes(HTMLAttributes, { class: "muharrir-toggle" }),
        0,
      ],
      markdownTokenName: "toggle",
      markdownTokenizer: spec.markdownTokenizer,
      parseMarkdown: (token, helpers) => {
        const attrs = token["attributes"] as Record<string, unknown> | undefined;
        const inner = token.tokens ?? [];
        const first = inner[0] as MarkdownToken | undefined;
        const match = first?.type === "paragraph" ? SUMMARY.exec(first.text ?? "") : null;
        const summary = helpers.parseInline(helpers.tokenizeInline?.(match?.[1] ?? "") ?? []);
        const restOfFirst = match && first ? (first.text ?? "").slice(match[0].length) : "";
        const body = [
          ...(restOfFirst.trim() === ""
            ? []
            : [
                helpers.createNode(
                  "paragraph",
                  undefined,
                  helpers.parseInline(helpers.tokenizeInline?.(restOfFirst) ?? []),
                ),
              ]),
          ...helpers.parseChildren(match ? inner.slice(1) : inner),
        ];
        return helpers.createNode("toggle", attrs, [
          helpers.createNode("toggleSummary", undefined, summary),
          helpers.createNode("toggleContent", undefined, body),
        ]);
      },
      renderMarkdown: (node, h) => {
        const attrs =
          spec.renderMarkdown({ ...node, content: [] }, h).split("\n")[0] ?? ":::toggle";
        const [summary, content] = node.content ?? [];
        const head = `::summary ${h.renderChildren(summary?.content ?? [])}`;
        const body = h.renderChildren(content?.content ?? [], "\n\n");
        return `${attrs}\n\n${head}\n\n${body}${body ? "\n\n" : ""}:::`;
      },
    }),
    KernelExtensionBuilder.create({
      name: "muharrirToggleState",
      addProseMirrorPlugins: () => [toggleStatePlugin(ctx.options.persist)],
      addCommands() {
        return {
          insertToggle:
            () =>
            ({ state, tr, dispatch }) => {
              const { $from } = state.selection;
              const block = $from.parent;
              if (!block.isTextblock || $from.depth < 1) return false;
              const schema = state.schema;
              const toggleType = schema.nodes["toggle"];
              const summaryType = schema.nodes["toggleSummary"];
              const contentType = schema.nodes["toggleContent"];
              const paragraph = schema.nodes["paragraph"];
              if (!toggleType || !summaryType || !contentType || !paragraph) return false;
              const from = $from.before();
              const to = $from.after();
              const body = paragraph.createAndFill();
              const node = toggleType.createAndFill({ id: ctx.newId() }, [
                summaryType.create(null, block.content),
                contentType.create(null, body ? [body] : []),
              ]);
              if (!node || !body) return false;
              if (dispatch) {
                tr.replaceWith(from, to, node);
                // Open the new toggle. A toggle made from an empty line starts with its title (the caret in the summary,
                // which says what to write there); one made from a line of text keeps that text as the title and goes on
                // in its body.
                setToggleOpen(state, tr, from, true);
                if (block.content.size === 0)
                  tr.setSelection(Selection.near(tr.doc.resolve(from + 2)));
                else {
                  const bodyStart = from + 1 + (node.firstChild?.nodeSize ?? 2) + 2;
                  tr.setSelection(Selection.near(tr.doc.resolve(bodyStart)));
                }
              }
              return true;
            },
          toggleOpen:
            (pos?: number) =>
            ({ state, tr, dispatch }) => {
              const hit = toggleAround(state.doc, pos ?? state.selection.from);
              if (!hit) return false;
              if (dispatch) {
                const open = isToggleOpen(state, hit.node);
                setToggleOpen(state, tr, hit.pos, !open);
              }
              return true;
            },
        };
      },
    }),
    KernelNodeBuilder.create({
      name: "toggleSummary",
      content: "inline*",
      defining: true,
      selectable: false,
      addNodeView() {
        return ((props: ToggleViewProps): DomNodeView =>
          plainView(
            props,
            "muharrir-toggle__summary",
            ctx.t.t("toggle.titlePlaceholder"),
          )) as never;
      },
      parseHTML: () => [{ tag: "summary" }],
      renderHTML: () => ["summary", { class: "muharrir-toggle__summary" }, 0],
    }),
    KernelNodeBuilder.create({
      name: "toggleContent",
      content: "block*",
      defining: true,
      selectable: false,
      addNodeView() {
        return ((props: ToggleViewProps): DomNodeView =>
          plainView(props, "muharrir-toggle__content")) as never;
      },
      parseHTML: () => [{ tag: "div.muharrir-toggle__content" }],
      renderHTML: () => ["div", { class: "muharrir-toggle__content" }, 0],
    }),
  ],
});
