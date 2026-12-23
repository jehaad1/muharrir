export { isTocMarker } from "./marker.ts";

import {
  KernelExtensionBuilder,
  KernelNodeBuilder,
  Plugin,
  PluginKey,
  Selection,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { collectHeadings, fillToc, tocRange } from "./headings.ts";

/** Table-of-contents attributes (`docs/internals/schema.md §4.8`). */
export interface TocAttrs {
  readonly id: string | null;
  readonly minLevel: 1 | 2 | 3 | 4 | 5 | 6 | null;
  readonly maxLevel: 1 | 2 | 3 | 4 | 5 | 6 | null;
  readonly title: string | null;
}

const level = (v: unknown): number | null => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 6 ? n : null;
};

/** Table of contents: lists the document's headings (generated, never stored). */
export const toc: FeatureDefinition<"toc"> = /* @__PURE__ */ defineFeature({
  id: "toc",
  group: "structure",
  requires: ["heading"],
  nodes: ["toc"],
  blockAttrs: { types: ["toc"], keys: ["id"] },
  agent: {
    description: "A generated table of contents of the document's headings.",
    attrs: { minLevel: "1–6 or null", maxLevel: "1–6 or null", title: "optional heading text" },
  },
  sanitize: {
    nodes: {
      toc: (a) => {
        const min = level(a["minLevel"]);
        const max = level(a["maxLevel"]);
        return {
          ...a,
          minLevel: min,
          maxLevel: min !== null && max !== null && max < min ? min : max,
          title: typeof a["title"] === "string" ? a["title"].slice(0, 200) : null,
        };
      },
    },
  },
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "toc",
      addNodeView() {
        return ((props: {
          node: { attrs: Record<string, unknown> };
          editor: { state: { doc: never }; options: { element?: HTMLElement | null } };
        }) => {
          const nav = (
            props.editor.options.element?.ownerDocument ?? globalThis.document
          ).createElement("nav");
          nav.className = "muharrir-toc";
          nav.contentEditable = "false";
          const paint = (attrs: Record<string, unknown>): void => {
            nav.dataset["minLevel"] = String(attrs["minLevel"] ?? "");
            nav.dataset["maxLevel"] = String(attrs["maxLevel"] ?? "");
            const title = typeof attrs["title"] === "string" ? attrs["title"] : "";
            nav.setAttribute("aria-label", title || ctx.t.t("block.toc"));
            const { min, max } = tocRange(attrs);
            fillToc(nav, collectHeadings(props.editor.state.doc, min, max), ctx.t.t("toc.empty"));
          };
          paint(props.node.attrs);
          return {
            dom: nav,
            update: (node: { type: unknown; attrs: Record<string, unknown> }) => {
              if (node.type !== (props.node as unknown as { type: unknown }).type) return false;
              paint(node.attrs);
              return true;
            },
            ignoreMutation: () => true,
          };
        }) as never;
      },
      group: "block",
      atom: true,
      selectable: true,
      addAttributes() {
        const data = (name: string, attr: string) => ({
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute(attr),
          renderHTML: (a: Record<string, unknown>) =>
            a[name] !== null && a[name] !== undefined ? { [attr]: String(a[name]) } : {},
        });
        return {
          minLevel: data("minLevel", "data-min-level"),
          maxLevel: data("maxLevel", "data-max-level"),
          title: data("title", "data-title"),
        };
      },
      parseHTML: () => [{ tag: "nav.muharrir-toc" }],
      renderHTML: ({ node, HTMLAttributes }) => [
        "nav",
        {
          ...HTMLAttributes,
          class: "muharrir-toc",
          "aria-label":
            typeof node.attrs["title"] === "string" && node.attrs["title"] !== ""
              ? node.attrs["title"]
              : ctx.t.t("block.toc"),
        },
      ],
      renderMarkdown: () => "[TOC]",
    }),
    // The list is generated: repaint every toc when the document changes; links move the selection to the heading.
    KernelExtensionBuilder.create({
      name: "muharrirTocRefresh",
      addProseMirrorPlugins: () => [
        new Plugin({
          key: new PluginKey("muharrirTocRefresh"),
          view: () => ({
            update(view, prev) {
              if (view.state.doc === prev.doc) return;
              for (const nav of view.dom.querySelectorAll<HTMLElement>("nav.muharrir-toc")) {
                const { min, max } = tocRange({
                  minLevel: nav.dataset["minLevel"],
                  maxLevel: nav.dataset["maxLevel"],
                });
                fillToc(nav, collectHeadings(view.state.doc, min, max), ctx.t.t("toc.empty"));
              }
            },
          }),
          props: {
            handleDOMEvents: {
              click(view, event) {
                const link = (event.target as HTMLElement | null)?.closest<HTMLElement>(
                  "nav.muharrir-toc a[data-heading-id]",
                );
                const id = link?.dataset["headingId"];
                if (!id) return false;
                event.preventDefault();
                let target = -1;
                view.state.doc.descendants((node, pos) => {
                  if (target >= 0) return false;
                  if (node.type.name === "heading" && node.attrs["id"] === id) target = pos;
                  return target < 0 && !node.isTextblock;
                });
                if (target < 0) return true;
                view.dispatch(
                  view.state.tr
                    .setSelection(Selection.near(view.state.doc.resolve(target + 1)))
                    .scrollIntoView(),
                );
                view.focus();
                return true;
              },
            },
          },
        }),
      ],
    }),
  ],
});
