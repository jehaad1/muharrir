import {
  type DocRange,
  type LazyChunk,
  lazyChunk,
  lazyMarkPlugin,
  strongDir,
} from "../../internal/lazy-marks.ts";
import {
  type EditorState,
  type EditorView,
  KernelExtensionBuilder,
  KernelMarkBuilder,
  mergeAttributes,
  Plugin,
  PluginKey,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Attributes of the `tag` mark: the tag's name as written, without the `#`. */
export interface TagAttrs {
  readonly name: string;
}

/** Options of the tag feature. */
export interface TagOptions {
  /**
   * Opens a tag (the host shows every note with it): Ctrl/Cmd-click, any click when the editor is read-only, or
   * Mod-Alt-T with the caret in a tag. `null` leaves tags as text with a mark.
   */
  readonly open: ((name: string) => void) | null;
}

const MAX = 128;
const tagKey = new PluginKey<readonly DocRange[] | null>("muharrirTag");

/**
 * The tag scanner's chunk, fetched on the first `#` an editor sees (internal; tests load it up front).
 *
 * @example
 * await tagScan.load();
 * @since 1.0.0
 */
export const tagScan: LazyChunk<typeof import("./scan.ts")> = /* @__PURE__ */ lazyChunk(
  () => import("./scan.ts"),
);

/** The name of the tag at a document position, or null. */
export function tagAt(state: EditorState, pos: number): string | null {
  const $pos = state.doc.resolve(pos);
  const mark = [...$pos.marks(), ...($pos.nodeAfter?.marks ?? [])].find(
    (m) => m.type.name === "tag",
  );
  const name = mark?.attrs["name"];
  return typeof name === "string" && name ? name : null;
}

const sanitizeTag = (a: Readonly<Record<string, unknown>>): Record<string, unknown> | null => {
  const name = typeof a["name"] === "string" ? a["name"].replace(/^#/, "").slice(0, MAX) : "";
  return name ? { name } : null;
};

/**
 * `#tag` marks: typed tags (Arabic and nested with `/`) are marked once the word is finished, edited tags follow
 * their text, code is never tagged. The text stays the source of truth; the mark is how it looks and how it opens.
 */
export const tag: FeatureDefinition<"tag", TagOptions> = /* @__PURE__ */ defineFeature<
  "tag",
  TagOptions
>({
  id: "tag",
  group: "mark",
  requires: ["paragraph"],
  marks: ["tag"],
  options: { open: null },
  keymap: {
    openTag: {
      keys: ["Mod-Alt-t"],
      description: "Open the tag at the caret",
      command: "openTag",
    },
  },
  agent: {
    description:
      "A #tag written in the text. Write the tag as text (#name); the mark follows the text.",
    attrs: { name: "tag name without #" },
  },
  fidelity: [{ format: "markdown", drops: [] }],
  sanitize: { marks: { tag: sanitizeTag } },
  extensions: (ctx) => {
    const open = (name: string | null): boolean => {
      if (!name || !ctx.options.open) return false;
      ctx.options.open(name);
      return true;
    };
    return [
      KernelMarkBuilder.create({
        name: "tag",
        inclusive: false,
        // Only marks this editor has (a tag-only profile has no link); itself too, as without `excludes`.
        excludes: ["tag", "link"].filter((n) => n === "tag" || ctx.enabled.has(n)).join(" "),
        addAttributes() {
          return {
            name: {
              default: "",
              parseHTML: (el: HTMLElement) => el.getAttribute("data-tag") ?? "",
              renderHTML: (attrs: Record<string, unknown>) => {
                const name = String(attrs["name"] ?? "");
                return { "data-tag": name, dir: strongDir(name) ?? "ltr" };
              },
            },
          };
        },
        parseHTML: () => [{ tag: "span.muharrir-tag[data-tag]" }],
        renderHTML: ({ HTMLAttributes }) => [
          "span",
          mergeAttributes(HTMLAttributes, { class: "muharrir-tag" }),
          0,
        ],
        // The text already carries the "#": Markdown and plain text keep it as written.
        renderMarkdown: (node, h) => h.renderChildren(node),
        addCommands() {
          return {
            openTag:
              () =>
              ({ state }: { state: EditorState }) =>
                open(tagAt(state, state.selection.from)),
          };
        },
        addKeyboardShortcuts() {
          return {
            "Mod-Alt-t": () => open(tagAt(this.editor.state, this.editor.state.selection.from)),
          };
        },
        addProseMirrorPlugins() {
          const type = this.type;
          return [lazyMarkPlugin(tagKey, "#", tagScan, (m) => m.tagScanner(type))];
        },
      }),
      KernelExtensionBuilder.create({
        name: "muharrirTagClick",
        addProseMirrorPlugins() {
          // Like links: a plain click while editing places the caret; Ctrl/Cmd-click (or any click read-only) opens.
          const onClick = (view: EditorView, event: MouseEvent): boolean => {
            const el =
              event.target instanceof Element
                ? event.target.closest(".muharrir-tag[data-tag]")
                : null;
            if (!el || !view.dom.contains(el)) return false;
            if (view.editable && !(event.ctrlKey || event.metaKey)) return false;
            if (!open(el.getAttribute("data-tag"))) return false;
            event.preventDefault();
            return true;
          };
          return [new Plugin({ props: { handleDOMEvents: { click: onClick } } })];
        },
      }),
    ];
  },
});
